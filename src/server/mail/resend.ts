import { textToHtml } from "./gmail";
import { bareAddress, headerValue, parseMessageIds, type MailTransport, type OutboundEmail, type ReceivedEmail, type SendResult } from "./transport";

const API = "https://api.resend.com";

/** Resend: outbound via POST /emails, inbound bodies via GET /emails/receiving/{id}. */
export class ResendTransport implements MailTransport {
  readonly name = "resend";
  constructor(
    private apiKey: string,
    private timeoutMs = 10_000,
  ) {}

  async send(email: OutboundEmail): Promise<SendResult> {
    let res: Response;
    try {
      res = await fetch(`${API}/emails`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": email.idempotencyKey.slice(0, 256),
        },
        body: JSON.stringify({
          from: email.from,
          to: [email.to],
          subject: email.subject,
          text: email.text,
          html: textToHtml(email.text),
          ...(email.replyTo ? { reply_to: email.replyTo } : {}),
          ...(email.headers && Object.keys(email.headers).length ? { headers: email.headers } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      // The request may or may not have reached Resend; a retry with the same key is safe.
      return { ok: false, kind: "uncertain", error: `network error: ${(e as Error).message}` };
    }
    const bodyText = await res.text().catch(() => "");
    if (res.ok) {
      try {
        const id = (JSON.parse(bodyText) as { id?: string }).id;
        if (id) return { ok: true, providerId: id };
      } catch {
        /* fall through */
      }
      return { ok: false, kind: "uncertain", error: `accepted without an id: ${bodyText.slice(0, 200)}` };
    }
    const detail = `${res.status} ${bodyText.slice(0, 300)}`;
    if (res.status === 409 || res.status === 429 || res.status >= 500) return { ok: false, kind: "transient", error: detail };
    return { ok: false, kind: "permanent", error: detail };
  }

  async fetchReceived(emailId: string): Promise<ReceivedEmail> {
    const res = await fetch(`${API}/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`Resend receiving API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const d = (await res.json()) as {
      id: string;
      from: string;
      to?: string[];
      received_for?: string[];
      subject?: string;
      text?: string | null;
      html?: string | null;
      headers?: Record<string, string | string[]> | null;
      message_id?: string | null;
      created_at?: string;
    };
    const headers: Record<string, string> = Object.fromEntries(
      Object.entries(d.headers ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(" ") : String(v)]),
    );
    return {
      providerEmailId: d.id,
      from: bareAddress(d.from),
      to: [...(d.to ?? []), ...(d.received_for ?? [])].map(bareAddress),
      subject: d.subject ?? "",
      text: d.text ?? null,
      html: d.html ?? null,
      headers,
      messageId: d.message_id ?? headerValue(headers, "message-id"),
      inReplyTo: parseMessageIds(headerValue(headers, "in-reply-to"))[0] ?? null,
      references: parseMessageIds(headerValue(headers, "references")),
      receivedAt: d.created_at ? new Date(d.created_at) : new Date(),
    };
  }
}
