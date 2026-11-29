export interface OutboundEmail {
  /** Stable per logical send; providers that support it use it to drop duplicate submissions. */
  idempotencyKey: string;
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
}

export type SendResult =
  | { ok: true; providerId: string }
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
}

export interface MailTransport {
  readonly name: string;
  send(email: OutboundEmail): Promise<SendResult>;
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
