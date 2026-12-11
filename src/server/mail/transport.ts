export interface OutboundEmail {
  /** Stable per logical send; providers that support it use it to drop duplicate submissions. */
  idempotencyKey: string;
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
  /** Provider conversation id to continue (Gmail threadId), when known. */
  threadRef?: string | null;
}

export type SendResult =
  | { ok: true; providerId: string; threadRef?: string | null; rfcMessageId?: string | null }
  | { ok: false; kind: "transient" | "permanent" | "uncertain"; error: string };

export interface ReceivedEmail {
  providerEmailId: string;
  from: string;
  to: string[];
  subject: string;
  text: string | null;
  html: string | null;
  headers: Record<string, string>;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  receivedAt: Date;
  /** Provider conversation id (Gmail threadId), when the provider has one. */
  threadRef?: string | null;
}

export interface MailboxMeta {
  id: string;
  threadRef: string | null;
  from: string;
  subject: string;
  /** Provider folder/label ids (Gmail labelIds: INBOX, SPAM, TRASH, SENT, CATEGORY_…). */
  labels?: string[];
}

/** A provider mailbox that the scheduler polls for replies (Gmail). */
export interface MailboxReader {
  /** Ids of inbox messages received since the mailbox was connected, newest first. */
  listInboxIds(): Promise<string[]>;
  getMeta(id: string): Promise<MailboxMeta>;
  getFull(id: string): Promise<ReceivedEmail>;
}

export interface MailTransport {
  readonly name: string;
  send(email: OutboundEmail): Promise<SendResult>;
  /** Present when replies are read by polling a mailbox instead of a webhook. */
  readonly mailbox?: MailboxReader;
  /** True when the provider confirms delivery with events (otherwise SENT is final). */
  readonly deliveryEvents?: boolean;
}

/** "Riya <riya@x.com>" → "riya@x.com" (lower-cased). */
export function bareAddress(addr: string): string {
  const m = /<([^>]+)>/.exec(addr);
  return (m ? m[1] : addr).trim().toLowerCase();
}

export function headerValue(headers: Record<string, string>, name: string): string | null {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? String(headers[key]) : null;
}

export function parseMessageIds(v: string | null | undefined): string[] {
  if (!v) return [];
  return (v.match(/<[^>]+>/g) ?? v.split(/\s+/)).map((s) => s.trim()).filter(Boolean);
}
