import "server-only";
import { offsetClock, systemClock, type Clock } from "./clock";
import type { Db } from "./db/types";
import { DEFAULT_SIGNATURE } from "./engine/render";
import { rulesInterpreter } from "./engine/interpret";
import { GmailTransport, loadGmailAccount, saveGmailAccount, type GoogleClient, type MailAccount } from "./mail/gmail";
import { ResendTransport } from "./mail/resend";
import { TestTransport } from "./mail/test-transport";
import type { MailTransport } from "./mail/transport";
import { getDb } from "./runtime-db";
import { keyFrom, open } from "./secretbox";
import { DEFAULT_CONFIG, type AppConfig, type Ctx } from "./service/context";

const g = globalThis as unknown as { __glowleafTestMail?: TestTransport };

/** Test controls (simulated replies, clock offset) exist only outside Vercel production. */
export function testControlsEnabled(): boolean {
  return process.env.TEST_CONTROLS === "1" && process.env.VERCEL_ENV !== "production";
}

export type MailMode = "gmail" | "resend" | "test";

/** Gmail is used when Google OAuth is configured (client + encryption key); then Resend; else the test mailbox. */
export function configuredMailMode(): MailMode {
  if (process.env.MAIL_TRANSPORT === "test") return "test";
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.TOKEN_ENCRYPTION_KEY) return "gmail";
  if (process.env.RESEND_API_KEY) return "resend";
  return "test";
}

/** @deprecated use the mode of the transport in a Ctx; kept for callers that only need the Resend/test distinction. */
export function mailMode(): MailMode {
  return configuredMailMode();
}

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
}

export function configFromEnv(): AppConfig {
  const allowed = (process.env.EMAIL_ALLOWED_RECIPIENTS ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const mode = configuredMailMode();
  return {
    ...DEFAULT_CONFIG,
    mailFrom: process.env.MAIL_FROM || DEFAULT_CONFIG.mailFrom,
    // Without a configured receiving domain, live mail carries no Reply-To rather than an unroutable one.
    inboundDomain: process.env.INBOUND_DOMAIN || (mode === "test" ? DEFAULT_CONFIG.inboundDomain : ""),
    reminderAfterMin: num(process.env.REMINDER_AFTER_MINUTES, DEFAULT_CONFIG.reminderAfterMin),
    cutoffAfterMin: num(process.env.CUTOFF_AFTER_MINUTES, DEFAULT_CONFIG.cutoffAfterMin),
    reportDeadlineMin: num(process.env.REPORT_DEADLINE_MINUTES, DEFAULT_CONFIG.reportDeadlineMin),
    mailboxPollIntervalMin: num(process.env.MAILBOX_CHECK_MINUTES, DEFAULT_CONFIG.mailboxPollIntervalMin),
    signature: { brandName: process.env.BRAND_NAME || DEFAULT_SIGNATURE.brandName, signOff: process.env.SIGN_OFF || DEFAULT_SIGNATURE.signOff },
    appBaseUrl: process.env.APP_BASE_URL || null,
    allowedRecipients: allowed.length ? allowed : null,
  };
}

export function googleClient(): GoogleClient | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Comma-separated Google accounts allowed to be the sending mailbox. Empty → no account can connect via the web flow. */
export function allowedGoogleAccounts(): string[] {
  return (process.env.GOOGLE_ALLOWED_ACCOUNTS ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Seeds the Gmail account from GOOGLE_REFRESH_TOKEN (server env) when the database has
 * none, or when the env token was replaced. The token is verified against Google and the
 * mailbox address is read from the Gmail profile.
 */
async function ensureGmailAccount(db: Db, clock: Clock, key: Buffer, client: GoogleClient): Promise<MailAccount | null> {
  const existing = await loadGmailAccount(db);
  const envToken = process.env.GOOGLE_REFRESH_TOKEN?.trim();
  if (!envToken) return existing;
  if (existing) {
    try {
      if (open(existing.refresh_token_enc, key) === envToken) return existing;
    } catch {
      /* key changed: re-seed below */
    }
  }
  const tok = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: envToken, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(10_000),
  });
  const t = (await tok.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string };
  if (!tok.ok || !t.access_token) return existing;
  const scopes = t.scope ?? "";
  if (!/gmail\.send/.test(scopes) || !/gmail\.readonly|gmail\.modify|mail\.google\.com/.test(scopes)) return existing;
  const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(10_000) });
  const p = (await prof.json().catch(() => ({}))) as { emailAddress?: string };
  if (!prof.ok || !p.emailAddress) return existing;
  const allowed = allowedGoogleAccounts();
  if (allowed.length && !allowed.includes(p.emailAddress.toLowerCase())) return existing;
  const now = clock.now();
  await saveGmailAccount(db, key, { email: p.emailAddress, refreshToken: envToken, accessToken: t.access_token, expiresAt: new Date(now.getTime() + (t.expires_in ?? 3600) * 1000), scopes, now });
  return loadGmailAccount(db);
}

export interface MailStatus {
  mode: MailMode;
  account: string | null;
  status: "connected" | "needs_reconnect" | "not_connected" | null;
  lastPollAt: string | null;
  lastError: string | null;
}

async function buildTransport(db: Db, clock: Clock, config: AppConfig): Promise<{ transport: MailTransport; status: MailStatus }> {
  const mode = configuredMailMode();
  if (mode === "gmail") {
    const key = keyFrom(process.env.TOKEN_ENCRYPTION_KEY);
    const client = googleClient()!;
    const account = await ensureGmailAccount(db, clock, key, client).catch(() => loadGmailAccount(db));
    if (account) {
      config.mailFrom = `${config.signature.signOff} <${account.email}>`;
      config.inboundDomain = ""; // replies come back to the Gmail inbox; no reply+token address
      return {
        transport: new GmailTransport({ db, key, client, account, now: () => clock.now() }),
        status: { mode, account: account.email, status: account.status, lastPollAt: account.last_poll_at?.toISOString() ?? null, lastError: account.last_error },
      };
    }
    // Gmail configured but not connected yet: fall through to Resend/test, and say so.
    const fallback = process.env.RESEND_API_KEY ? new ResendTransport(process.env.RESEND_API_KEY) : testTransport();
    return { transport: fallback, status: { mode, account: null, status: "not_connected", lastPollAt: null, lastError: null } };
  }
  if (mode === "resend") return { transport: new ResendTransport(process.env.RESEND_API_KEY!), status: { mode, account: null, status: null, lastPollAt: null, lastError: null } };
  return { transport: testTransport(), status: { mode, account: null, status: null, lastPollAt: null, lastError: null } };
}

function testTransport(): TestTransport {
  g.__glowleafTestMail ??= new TestTransport();
  return g.__glowleafTestMail;
}

/** Kept for callers that need a transport without a database (none in production paths). */
export function transportFromEnv(): MailTransport {
  return configuredMailMode() === "resend" ? new ResendTransport(process.env.RESEND_API_KEY!) : testTransport();
}

export async function getCtxWithMail(): Promise<{ ctx: Ctx; mail: MailStatus }> {
  const db = await getDb();
  let clock = systemClock;
  if (testControlsEnabled()) {
    const r = await db.query<{ value: string }>("select value from app_settings where key = 'clock_offset_ms'");
    const offset = Number(r.rows[0]?.value ?? 0);
    if (offset) clock = offsetClock(offset);
  }
  const config = configFromEnv();
  const { transport, status } = await buildTransport(db, clock, config);
  return { ctx: { db, clock, transport, interpreter: rulesInterpreter, config }, mail: status };
}

export async function getCtx(): Promise<Ctx> {
  return (await getCtxWithMail()).ctx;
}
