import type { MailTransport, OutboundEmail, SendResult } from "./transport";

export type TestBehaviour = "ok" | "transient" | "permanent" | "uncertain";

export interface TestSent extends OutboundEmail {
  providerId: string;
}

/**
 * In-process mailbox used by the automated tests and the local demo.
 * It honours idempotency keys like a real provider: re-submitting a key
 * returns the original provider id without accepting a second email.
 */
export class TestTransport implements MailTransport {
  readonly name = "test";
  readonly sent: TestSent[] = [];
  private byKey = new Map<string, string>();
  /** Queue of behaviours per recipient address (consumed one per send). */
  private plan = new Map<string, TestBehaviour[]>();
  private seq = 0;
  submissions = 0;

  failNext(address: string, ...behaviours: TestBehaviour[]): void {
    const k = address.toLowerCase();
    this.plan.set(k, [...(this.plan.get(k) ?? []), ...behaviours]);
  }

  async send(email: OutboundEmail): Promise<SendResult> {
    this.submissions++;
    const queue = this.plan.get(email.to.toLowerCase());
    const behaviour = queue?.shift() ?? "ok";
    if (behaviour === "transient") return { ok: false, kind: "transient", error: "simulated 503 from provider" };
    if (behaviour === "permanent") return { ok: false, kind: "permanent", error: "simulated 422: recipient rejected" };
    const existing = this.byKey.get(email.idempotencyKey);
    if (existing) return { ok: true, providerId: existing };
    const providerId = `test-${++this.seq}`;
    this.byKey.set(email.idempotencyKey, providerId);
    this.sent.push({ ...email, providerId });
    if (behaviour === "uncertain") return { ok: false, kind: "uncertain", error: "simulated timeout after submission" };
    return { ok: true, providerId };
  }

  to(address: string): TestSent[] {
    return this.sent.filter((s) => s.to.toLowerCase() === address.toLowerCase());
  }
}
