import type { Queryable } from "../db/types";
import { open, seal } from "../secretbox";
import { bareAddress, headerValue, parseMessageIds, type MailboxMeta, type MailboxReader, type MailTransport, type OutboundEmail, type ReceivedEmail, type SendResult } from "./transport";

/**
 * Gmail via Google OAuth: sends from the connected mailbox (so any roster address
 * can be emailed) and reads creator replies from the same inbox.
 * Scopes: gmail.send + gmail.readonly (+ openid email to learn the address).
 */

export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
}

export interface MailAccount {
  id: string;
  email: string;
  refresh_token_enc: string;
  access_token_enc: string | null;
  access_expires_at: Date | null;
  status: "connected" | "needs_reconnect";
  connected_at: Date;
  last_error: string | null;
  last_poll_at: Date | null;
}

export async function loadGmailAccount(q: Queryable): Promise<MailAccount | null> {
  const r = await q.query("select * from mail_accounts where id = 'gmail'");
  const row = r.rows[0];
  if (!row) return null;
  const d = (v: unknown) => (v == null ? null : v instanceof Date ? v : new Date(String(v)));
  return { ...(row as unknown as MailAccount), access_expires_at: d(row.access_expires_at), connected_at: d(row.connected_at)!, last_poll_at: d(row.last_poll_at) };
}

export async function saveGmailAccount(q: Queryable, key: Buffer, a: { email: string; refreshToken: string; accessToken: string; expiresAt: Date; scopes: string; now: Date }): Promise<void> {
  await q.query(
    `insert into mail_accounts (id, provider, email, refresh_token_enc, access_token_enc, access_expires_at, scopes, status, last_error, connected_at)
     values ('gmail', 'gmail', $1, $2, $3, $4, $5, 'connected', null, $6)
     on conflict (id) do update set email = excluded.email, refresh_token_enc = excluded.refresh_token_enc, access_token_enc = excluded.access_token_enc,
       access_expires_at = excluded.access_expires_at, scopes = excluded.scopes, status = 'connected', last_error = null, connected_at = excluded.connected_at`,
    [a.email.toLowerCase(), seal(a.refreshToken, key), seal(a.accessToken, key), a.expiresAt, a.scopes, a.now],
  );
}

class AuthError extends Error {}

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function encodeHeader(v: string): string {
  // RFC 2047 for non-ASCII (₹ in subjects is not expected, but names may contain it).
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

function encodeAddress(addr: string): string {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(addr);
  if (!m || !m[1]) return addr.trim();
  return `${encodeHeader(m[1].replace(/^"|"$/g, ""))} <${m[2]}>`;
}

function escapeHtml(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The same words as the plain text, as simple HTML paragraphs (what a person writing in Gmail produces). */
export function textToHtml(text: string): string {
  const paras = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  return `<div dir="ltr">${paras}</div>`;
}

function b64lines(s: string): string {
  return Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
}

/**
 * RFC 5322 message with a plain-text and an HTML version of the same words
 * (multipart/alternative, like mail written in Gmail), base64 parts, CRLF line endings.
 */
export function buildMime(e: OutboundEmail, messageId: string): string {
  const boundary = `glowleaf-${messageId.replace(/[^A-Za-z0-9]/g, "").slice(0, 40)}`;
  const headers = [
    `From: ${encodeAddress(e.from)}`,
    `To: ${e.to}`,
    `Subject: ${encodeHeader(e.subject)}`,
    `Message-ID: ${messageId}`,
    // Gmail replaces Message-ID on send; this header survives in the Sent copy and identifies the logical send.
    `X-Glowleaf-Key: ${e.idempotencyKey}`,
    ...(e.replyTo ? [`Reply-To: ${e.replyTo}`] : []),
    ...Object.entries(e.headers ?? {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type: string, body: string) =>
    [`--${boundary}`, `Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", b64lines(body)].join("\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${part("text/plain", e.text)}\r\n${part("text/html", textToHtml(e.text))}\r\n--${boundary}--\r\n`;
}

export interface GmailOptions {
  db: Queryable;
  key: Buffer;
  client: GoogleClient;
  account: MailAccount;
  now: () => Date;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class GmailTransport implements MailTransport {
  readonly name = "gmail";
  readonly deliveryEvents = false;
  readonly mailbox: MailboxReader;
  private fetch: typeof fetch;

  constructor(private o: GmailOptions) {
    this.fetch = o.fetchImpl ?? fetch;
    this.mailbox = {
      listInboxIds: () => this.listInboxIds(),
      getMeta: (id) => this.getMeta(id),
      getFull: (id) => this.getFull(id),
    };
  }

  get email(): string {
    return this.o.account.email;
  }

  private async accessToken(force = false): Promise<string> {
    const a = this.o.account;
    if (!force && a.access_token_enc && a.access_expires_at && a.access_expires_at.getTime() - this.o.now().getTime() > 60_000) {
      return open(a.access_token_enc, this.o.key);
    }
    const res = await this.fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.o.client.clientId,
        client_secret: this.o.client.clientSecret,
        refresh_token: open(a.refresh_token_enc, this.o.key),
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000),
    });
    const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !j.access_token) {
      if (j.error === "invalid_grant" || res.status === 400 || res.status === 401) {
        await this.o.db.query("update mail_accounts set status = 'needs_reconnect', last_error = $1 where id = 'gmail'", [
          `Google refused the stored authorization (${j.error ?? res.status}): reconnect Gmail`,
        ]);
        a.status = "needs_reconnect";
        throw new AuthError(`Gmail authorization expired or revoked (${j.error ?? res.status})`);
      }
      throw new Error(`Google token endpoint ${res.status}`);
    }
    const expires = new Date(this.o.now().getTime() + (j.expires_in ?? 3600) * 1000);
    a.access_token_enc = seal(j.access_token, this.o.key);
    a.access_expires_at = expires;
    await this.o.db.query("update mail_accounts set access_token_enc = $1, access_expires_at = $2 where id = 'gmail'", [a.access_token_enc, expires]);
    return j.access_token;
  }

  private async api(path: string, init: RequestInit = {}, retryAuth = true): Promise<Response> {
    const token = await this.accessToken();
    const res = await this.fetch(`${GMAIL}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000),
    });
    if (res.status === 401 && retryAuth) {
      await this.accessToken(true);
      return this.api(path, init, false);
    }
    return res;
  }

  async send(e: OutboundEmail): Promise<SendResult> {
    const host = this.o.account.email.split("@")[1] ?? "glowleaf.local";
    const messageId = `<${e.idempotencyKey}@${host}>`;
    let res: Response;
    try {
      // Reconcile first: if an earlier attempt was accepted (e.g. timed out after submit), do not send again.
      const prior = await this.findSent(e);
      if (prior) return { ok: true, providerId: prior.id, threadRef: prior.threadId, rfcMessageId: prior.rfcMessageId ?? messageId };
      res = await this.api("/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw: b64url(Buffer.from(buildMime(e, messageId), "utf8")), ...(e.threadRef ? { threadId: e.threadRef } : {}) }),
      });
    } catch (err) {
      if (err instanceof AuthError) return { ok: false, kind: "transient", error: err.message };
      return { ok: false, kind: "uncertain", error: `network error: ${(err as Error).message}` };
    }
    const text = await res.text().catch(() => "");
    if (res.ok) {
      let j: { id?: string; threadId?: string } = {};
      try {
        j = JSON.parse(text) as { id?: string; threadId?: string };
      } catch {
        /* fall through */
      }
      if (j.id) {
        // Store the Message-ID Gmail actually used, so replies from any mail client match by References.
        const real = await this.headersOf(j.id).then((h) => h["message-id"] ?? null).catch(() => null);
        return { ok: true, providerId: j.id, threadRef: j.threadId ?? null, rfcMessageId: real ?? messageId };
      }
      return { ok: false, kind: "uncertain", error: `accepted without an id: ${text.slice(0, 200)}` };
    }
    const detail = `${res.status} ${text.slice(0, 300)}`;
    if (res.status === 429 || res.status >= 500 || /rateLimitExceeded|userRateLimitExceeded|backendError/.test(text)) return { ok: false, kind: "transient", error: detail };
    if (res.status === 401) return { ok: false, kind: "transient", error: detail };
    return { ok: false, kind: "permanent", error: detail };
  }

  /**
   * Finds an earlier accepted attempt of the same logical send among recent Sent mail to the
   * same recipient, by the X-Glowleaf-Key header (Gmail rewrites Message-ID, so that cannot be used).
   */
  private async findSent(e: OutboundEmail): Promise<{ id: string; threadId: string; rfcMessageId: string | null } | null> {
    const q = encodeURIComponent(`in:sent to:${e.to} newer_than:3d`);
    const res = await this.api(`/messages?q=${q}&maxResults=20`);
    if (!res.ok) return null;
    const j = (await res.json()) as { messages?: { id: string; threadId: string }[] };
    for (const m of j.messages ?? []) {
      const h = await this.headersOf(m.id);
      if (h["x-glowleaf-key"] === e.idempotencyKey) return { id: m.id, threadId: m.threadId, rfcMessageId: h["message-id"] ?? null };
    }
    return null;
  }

  /** Selected headers of one message (lower-cased names). */
  private async headersOf(id: string): Promise<Record<string, string>> {
    const res = await this.api(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=X-Glowleaf-Key`);
    if (!res.ok) throw new Error(`Gmail metadata ${res.status}`);
    const j = (await res.json()) as { payload?: { headers?: { name: string; value: string }[] } };
    return Object.fromEntries((j.payload?.headers ?? []).map((x) => [x.name.toLowerCase(), x.value]));
  }

  async listInboxIds(): Promise<string[]> {
    const after = Math.floor(this.o.account.connected_at.getTime() / 1000) - 60;
    const ids: string[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 3; page++) {
      // Every folder: Inbox, Spam, Trash, archived mail and any label (drafts and chats excluded).
      const q = encodeURIComponent(`after:${after} -in:drafts -in:chats`);
      const res = await this.api(`/messages?q=${q}&maxResults=50&includeSpamTrash=true${pageToken ? `&pageToken=${pageToken}` : ""}`);
      if (!res.ok) throw new Error(`Gmail list ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const j = (await res.json()) as { messages?: { id: string }[]; nextPageToken?: string };
      ids.push(...(j.messages ?? []).map((m) => m.id));
      if (!j.nextPageToken) break;
      pageToken = j.nextPageToken;
    }
    return ids;
  }

  async getMeta(id: string): Promise<MailboxMeta> {
    const res = await this.api(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
    if (!res.ok) throw new Error(`Gmail get ${res.status}`);
    const j = (await res.json()) as { id: string; threadId?: string; labelIds?: string[]; payload?: { headers?: { name: string; value: string }[] } };
    const h = Object.fromEntries((j.payload?.headers ?? []).map((x) => [x.name, x.value]));
    return { id: j.id, threadRef: j.threadId ?? null, from: bareAddress(headerValue(h, "from") ?? ""), subject: headerValue(h, "subject") ?? "", labels: j.labelIds ?? [] };
  }

  async getFull(id: string): Promise<ReceivedEmail> {
    const res = await this.api(`/messages/${encodeURIComponent(id)}?format=full`);
    if (!res.ok) throw new Error(`Gmail get ${res.status}`);
    const j = (await res.json()) as GmailMessage;
    const headers: Record<string, string> = Object.fromEntries((j.payload?.headers ?? []).map((x) => [x.name, x.value]));
    const { text, html } = extractBodies(j.payload);
    return {
      providerEmailId: `gmail:${j.id}`,
      from: bareAddress(headerValue(headers, "from") ?? ""),
      to: (headerValue(headers, "to") ?? this.o.account.email).split(",").map(bareAddress),
      subject: headerValue(headers, "subject") ?? "",
      text,
      html,
      headers,
      messageId: headerValue(headers, "message-id"),
      inReplyTo: parseMessageIds(headerValue(headers, "in-reply-to"))[0] ?? null,
      references: parseMessageIds(headerValue(headers, "references")),
      receivedAt: j.internalDate ? new Date(Number(j.internalDate)) : this.o.now(),
      threadRef: j.threadId ?? null,
    };
  }
}

interface GmailPart {
  mimeType?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
}
interface GmailMessage {
  id: string;
  threadId?: string;
  internalDate?: string;
  payload?: GmailPart;
}

/** First text/plain and text/html bodies in a Gmail MIME tree (attachments ignored). */
export function extractBodies(p: GmailPart | undefined): { text: string | null; html: string | null } {
  let text: string | null = null;
  let html: string | null = null;
  const walk = (part: GmailPart | undefined) => {
    if (!part) return;
    const isAttachment = (part.headers ?? []).some((h) => h.name.toLowerCase() === "content-disposition" && /attachment/i.test(h.value));
    if (!isAttachment && part.body?.data) {
      if (part.mimeType === "text/plain" && text == null) text = fromB64url(part.body.data).toString("utf8");
      if (part.mimeType === "text/html" && html == null) html = fromB64url(part.body.data).toString("utf8");
    }
    for (const c of part.parts ?? []) walk(c);
  };
  walk(p);
  return { text, html };
}
