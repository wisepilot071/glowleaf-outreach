import crypto from "node:crypto";
import { Webhook } from "svix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TestTransport } from "@/server/mail/test-transport";
import { buildRoster } from "@/server/workbook/build";
import { harness, upload, type Harness } from "./helpers";

let h: Harness;
const secret = "whsec_" + crypto.randomBytes(24).toString("base64");
const g = globalThis as unknown as { __glowleafDb?: Promise<unknown>; __glowleafTestMail?: TestTransport };

beforeEach(async () => {
  h = await harness();
  g.__glowleafDb = Promise.resolve(h.db);
  vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
  vi.stubEnv("RESEND_API_KEY", "re_test_placeholder");
  vi.stubEnv("MAIL_TRANSPORT", "test");
  vi.stubEnv("CRON_SECRET", "cron-secret-for-tests-0123456789");
  vi.stubEnv("TEST_CONTROLS", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  g.__glowleafDb = undefined;
  await h.close();
});

function signed(payload: object, id = `msg_${crypto.randomUUID()}`) {
  const body = JSON.stringify(payload);
  const ts = new Date();
  const sig = new Webhook(secret).sign(id, ts, body);
  return new Request("http://localhost/api/inbound/resend", {
    method: "POST",
    headers: { "svix-id": id, "svix-timestamp": String(Math.floor(ts.getTime() / 1000)), "svix-signature": sig, "content-type": "application/json" },
    body,
  });
}

describe("Resend inbound webhook route", () => {
  it("verifies the signature, fetches the body by email id, matches the reply address and confirms", async () => {
    const res = await upload(h, await buildRoster([{ id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 }], [{ invite: "INV-001", creator: "C001" }]));
    if (res.kind !== "created") throw new Error(res.kind);
    const token = String((await h.db.query("select reply_token from invitations")).rows[0].reply_token);

    const fetchMock = vi.fn(async (url: string | URL) => {
      expect(String(url)).toBe("https://api.resend.com/emails/receiving/rcv_123");
      return new Response(
        JSON.stringify({
          id: "rcv_123",
          from: "Riya Kapoor <Riya@Creators.test>",
          to: [`reply+${token}@inbound.glowleaf.test`],
          subject: "Re: [INV-001] Glow Serum Launch",
          text: "Yes please!\n\nOn Sun, 29 Nov 2026, Glowleaf wrote:\n> Can you confirm…",
          html: null,
          headers: { "message-id": "<abc@mail.creators.test>" },
          message_id: "<abc@mail.creators.test>",
          created_at: new Date().toISOString(),
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await import("@/app/api/inbound/resend/route");
    const event = { type: "email.received", created_at: new Date().toISOString(), data: { email_id: "rcv_123", from: "riya@creators.test", to: [`reply+${token}@inbound.glowleaf.test`], subject: "Re: [INV-001] Glow Serum Launch" } };
    const req = signed(event, "msg_fixed_1");
    const r = await POST(req);
    expect(r.status).toBe(200);
    const inv = (await h.db.query("select state, accepted_fee_paise, acceptance_evidence from invitations")).rows[0];
    expect(inv).toMatchObject({ state: "CONFIRMED", acceptance_evidence: "Yes please!" });
    expect(Number(inv.accepted_fee_paise)).toBe(1_000_000);

    // Same provider event delivered again: ignored.
    const again = await POST(signed(event, "msg_fixed_1"));
    expect(await again.json()).toMatchObject({ duplicate: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects unsigned or forged requests", async () => {
    const { POST } = await import("@/app/api/inbound/resend/route");
    const forged = new Request("http://localhost/api/inbound/resend", {
      method: "POST",
      headers: { "svix-id": "msg_x", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,AAAA" },
      body: JSON.stringify({ type: "email.received", data: { email_id: "x" } }),
    });
    expect((await POST(forged)).status).toBe(401);
    expect((await h.db.query("select count(*)::int c from messages where direction = 'IN'")).rows[0].c).toBe(0);
  });

  it("applies a signed bounce event to the message it refers to", async () => {
    const res = await upload(h, await buildRoster([{ id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 }], [{ invite: "INV-001", creator: "C001" }]));
    if (res.kind !== "created") throw new Error(res.kind);
    const pid = String((await h.db.query("select provider_id from messages where kind = 'OPENING'")).rows[0].provider_id);
    const { POST } = await import("@/app/api/inbound/resend/route");
    const r = await POST(signed({ type: "email.bounced", data: { email_id: pid, bounce: { message: "550 5.1.1 user unknown" } } }));
    expect(r.status).toBe(200);
    expect((await h.db.query("select state from invitations")).rows[0].state).toBe("ESCALATED");
  });
});

describe("scheduler and test-control routes", () => {
  it("cron tick requires the bearer secret", async () => {
    const { GET } = await import("@/app/api/cron/tick/route");
    expect((await GET(new Request("http://localhost/api/cron/tick"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/tick", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
    const ok = await GET(new Request("http://localhost/api/cron/tick", { headers: { authorization: "Bearer cron-secret-for-tests-0123456789" } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toHaveProperty("dispatch");
    // The every-minute scheduler authenticates with the token generated inside the database.
    const tok = String((await h.db.query("select value from app_settings where key = 'scheduler_token'")).rows[0].value);
    expect(tok).toMatch(/^[0-9a-f]{64}$/);
    const viaToken = await GET(new Request("http://localhost/api/cron/tick", { headers: { authorization: `Bearer ${tok}` } }));
    expect(viaToken.status).toBe(200);
  });

  it("test controls are absent unless explicitly enabled outside production", async () => {
    const { POST } = await import("@/app/api/test/reply/route");
    const body = JSON.stringify({ runToken: "x".repeat(32), inviteId: "INV-001", text: "yes" });
    expect((await POST(new Request("http://localhost/api/test/reply", { method: "POST", body }))).status).toBe(404);
    vi.stubEnv("TEST_CONTROLS", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await POST(new Request("http://localhost/api/test/reply", { method: "POST", body }))).status).toBe(404);
  });

  it("the manual 'check for replies now' endpoint needs a run link and is rate-limited", async () => {
    const res = await upload(h, await buildRoster([{ id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 }], [{ invite: "INV-001", creator: "C001" }]));
    if (res.kind !== "created") throw new Error(res.kind);
    const { POST } = await import("@/app/api/runs/[token]/check/route");
    const call = (token: string) => POST(new Request("http://localhost/api/runs/x/check", { method: "POST" }), { params: Promise.resolve({ token }) });
    expect((await call("abcdefghijklmnopqrstuvwxyz012345")).status).toBe(404);
    const first = await call(res.accessToken);
    expect(first.status).toBe(200);
    // The roster was created on the harness clock (days ago), so the real-clock pass also runs the overdue cutoff.
    expect(await first.json()).toMatchObject({ newReplies: 0, changed: ["INV-001"] });
    expect((await call(res.accessToken)).status).toBe(429);
  });

  it("the run API returns 404 for unknown links and never lists runs", async () => {
    const { GET } = await import("@/app/api/runs/[token]/route");
    const r = await GET(new Request("http://localhost/api/runs/abc"), { params: Promise.resolve({ token: "abcdefghijklmnopqrstuvwxyz012345" }) });
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});
