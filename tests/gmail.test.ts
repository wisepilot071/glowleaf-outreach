import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMime, extractBodies, GmailTransport, loadGmailAccount, saveGmailAccount } from "@/server/mail/gmail";
import type { MailboxMeta, MailboxReader, MailTransport, OutboundEmail, ReceivedEmail, SendResult } from "@/server/mail/transport";
import { keyFrom, open, seal } from "@/server/secretbox";
import { processDue } from "@/server/service/scheduler";
import { buildRoster } from "@/server/workbook/build";
import { harness, state, summaryOf, upload, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  vi.unstubAllGlobals();
  await h?.close();
});

const KEY = keyFrom(crypto.randomBytes(32).toString("hex"));
const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

describe("token encryption", () => {
  it("round-trips and never stores plaintext", () => {
    const sealed = seal("1//refresh-token", KEY);
    expect(sealed).not.toContain("refresh");
    expect(open(sealed, KEY)).toBe("1//refresh-token");
    expect(() => open(sealed, keyFrom(crypto.randomBytes(32).toString("hex")))).toThrow();
    expect(() => keyFrom("short")).toThrow();
  });
});

describe("MIME and body extraction", () => {
  it("builds a text + HTML message (like mail written in Gmail) with threading headers and UTF-8 body", () => {
    const raw = buildMime(
      { idempotencyKey: "k", from: "Glowleaf Partnerships <owner@brand.test>", to: "riya@creators.test", subject: "[INV-001] Glow Serum Launch", text: "Hi Riya,\n\nFee ₹10,000 <net>\nThanks", headers: { "In-Reply-To": "<a@x>", References: "<a@x>" } },
      "<glowleaf-1@brand.test>",
    );
    expect(raw).toContain("From: Glowleaf Partnerships <owner@brand.test>\r\n");
    expect(raw).toContain("Subject: [INV-001] Glow Serum Launch\r\n");
    expect(raw).toContain("Message-ID: <glowleaf-1@brand.test>\r\n");
    expect(raw).toContain("In-Reply-To: <a@x>\r\n");
    expect(raw).toMatch(/Content-Type: multipart\/alternative; boundary="glowleaf-[A-Za-z0-9]+"\r\n/);
    const blocks = raw.split("\r\n\r\n");
    const plain = Buffer.from(blocks[2].split("\r\n--")[0].replace(/\r\n/g, ""), "base64").toString("utf8");
    const html = Buffer.from(blocks[3].split("\r\n--")[0].replace(/\r\n/g, ""), "base64").toString("utf8");
    expect(plain).toBe("Hi Riya,\n\nFee ₹10,000 <net>\nThanks");
    expect(html).toBe('<div dir="ltr"><p>Hi Riya,</p>\n<p>Fee ₹10,000 &lt;net&gt;<br>Thanks</p></div>');
    expect(raw.trimEnd().endsWith("--")).toBe(true);
  });
  it("finds text/plain and text/html, skipping attachments", () => {
    const r = extractBodies({
      mimeType: "multipart/mixed",
      parts: [
        { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64url("Yes!") } }, { mimeType: "text/html", body: { data: b64url("<p>Yes!</p>") } }] },
        { mimeType: "text/plain", headers: [{ name: "Content-Disposition", value: "attachment; filename=a.txt" }], body: { data: b64url("ATTACHMENT") } },
      ],
    });
    expect(r).toEqual({ text: "Yes!", html: "<p>Yes!</p>" });
  });
});

describe("GmailTransport against a mocked Google API", () => {
  async function transport(fetchImpl: typeof fetch) {
    h = await harness();
    const now = new Date("2026-12-01T05:00:00Z");
    await saveGmailAccount(h.db, KEY, { email: "owner@brand.test", refreshToken: "1//rt", accessToken: "expired", expiresAt: new Date(now.getTime() - 1000), scopes: "gmail.send gmail.readonly", now });
    const account = (await loadGmailAccount(h.db))!;
    return new GmailTransport({ db: h.db, key: KEY, client: { clientId: "cid", clientSecret: "cs" }, account, now: () => now, fetchImpl });
  }

  it("refreshes the access token, reconciles, then sends into the given thread", async () => {
    const calls: { url: string; body?: string }[] = [];
    const t = await transport(async (url, init) => {
      const u = String(url);
      calls.push({ url: u, body: init?.body ? String(init.body) : undefined });
      if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "at-1", expires_in: 3600 }));
      if (u.includes("/messages?q=")) return new Response(JSON.stringify({}));
      if (u.endsWith("/messages/send")) return new Response(JSON.stringify({ id: "g-1", threadId: "t-9" }));
      if (u.includes("/messages/g-1?format=metadata")) return new Response(JSON.stringify({ payload: { headers: [{ name: "Message-Id", value: "<CAA586x@mail.gmail.com>" }] } }));
      return new Response("{}", { status: 404 });
    });
    const res = await t.send({ idempotencyKey: "glowleaf-m1", from: "Glowleaf Partnerships <owner@brand.test>", to: "riya@creators.test", subject: "[INV-001] X", text: "hi", threadRef: "t-9" });
    // Gmail rewrites Message-ID; the one Gmail actually used is stored.
    expect(res).toEqual({ ok: true, providerId: "g-1", threadRef: "t-9", rfcMessageId: "<CAA586x@mail.gmail.com>" });
    const send = calls.find((c) => c.url.endsWith("/messages/send"))!;
    const payload = JSON.parse(send.body!);
    expect(payload.threadId).toBe("t-9");
    const mime = Buffer.from(payload.raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
    expect(mime).toContain("To: riya@creators.test");
    expect(mime).toContain("X-Glowleaf-Key: glowleaf-m1");
    // The refreshed token is stored encrypted.
    const row = (await h.db.query("select access_token_enc from mail_accounts")).rows[0];
    expect(String(row.access_token_enc)).not.toContain("at-1");
  });

  it("does not send twice when an earlier attempt was accepted (X-Glowleaf-Key reconciliation)", async () => {
    let sends = 0;
    const t = await transport(async (url) => {
      const u = String(url);
      if (u.startsWith("https://oauth2")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
      if (u.includes("/messages?q=")) return new Response(JSON.stringify({ messages: [{ id: "g-other", threadId: "t-0" }, { id: "g-prior", threadId: "t-1" }] }));
      if (u.includes("/messages/g-other?")) return new Response(JSON.stringify({ payload: { headers: [{ name: "X-Glowleaf-Key", value: "glowleaf-zzz" }] } }));
      if (u.includes("/messages/g-prior?"))
        return new Response(JSON.stringify({ payload: { headers: [{ name: "X-Glowleaf-Key", value: "glowleaf-m2" }, { name: "Message-ID", value: "<real@mail.gmail.com>" }] } }));
      if (u.endsWith("/messages/send")) sends++;
      return new Response("{}");
    });
    const res = await t.send({ idempotencyKey: "glowleaf-m2", from: "a <owner@brand.test>", to: "x@y.test", subject: "s", text: "t" });
    expect(res).toEqual({ ok: true, providerId: "g-prior", threadRef: "t-1", rfcMessageId: "<real@mail.gmail.com>" });
    expect(sends).toBe(0);
  });

  it("classifies failures: 5xx transient, 400 permanent, network uncertain, revoked token transient + needs_reconnect", async () => {
    const mk = (send: () => Promise<Response>, tokenStatus = 200) =>
      transport(async (url) => {
        const u = String(url);
        if (u.startsWith("https://oauth2")) return tokenStatus === 200 ? new Response(JSON.stringify({ access_token: "at", expires_in: 3600 })) : new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
        if (u.includes("/messages?q=")) return new Response("{}");
        return send();
      });
    const e: OutboundEmail = { idempotencyKey: "glowleaf-m3", from: "a <owner@brand.test>", to: "x@y.test", subject: "s", text: "t" };
    expect(await (await mk(async () => new Response("down", { status: 503 }))).send(e)).toMatchObject({ ok: false, kind: "transient" });
    await h.close();
    expect(await (await mk(async () => new Response("bad", { status: 400 }))).send(e)).toMatchObject({ ok: false, kind: "permanent" });
    await h.close();
    expect(await (await mk(async () => { throw new Error("socket hang up"); })).send(e)).toMatchObject({ ok: false, kind: "uncertain" });
    await h.close();
    expect(await (await mk(async () => new Response("{}"), 400)).send(e)).toMatchObject({ ok: false, kind: "transient" });
    expect((await loadGmailAccount(h.db))?.status).toBe("needs_reconnect");
  });
});

/** Gmail-like transport: threads by (recipient, subject); inbox the test can drop mail into. */
class FakeGmail implements MailTransport {
  readonly name = "gmail";
  readonly deliveryEvents = false;
  sent: (OutboundEmail & { id: string; threadId: string })[] = [];
  inbox: (ReceivedEmail & { id: string })[] = [];
  fetchedFull: string[] = [];
  private n = 0;
  readonly mailbox: MailboxReader = {
    listInboxIds: async () => this.inbox.map((m) => m.id).reverse(),
    getMeta: async (id): Promise<MailboxMeta> => {
      const m = this.inbox.find((x) => x.id === id)!;
      return { id, threadRef: m.threadRef ?? null, from: m.from, subject: m.subject };
    },
    getFull: async (id) => {
      this.fetchedFull.push(id);
      const m = this.inbox.find((x) => x.id === id)!;
      return { ...m, providerEmailId: `gmail:${id}` };
    },
  };
  async send(e: OutboundEmail): Promise<SendResult> {
    const id = `g${++this.n}`;
    const threadId = e.threadRef ?? `t-${e.to}-${e.subject}`;
    this.sent.push({ ...e, id, threadId });
    return { ok: true, providerId: id, threadRef: threadId, rfcMessageId: `<${e.idempotencyKey}@brand.test>` };
  }
  deliver(m: Partial<ReceivedEmail> & { from: string; text: string; threadRef: string | null; id: string }) {
    this.inbox.push({ to: ["owner@brand.test"], subject: "Re: x", html: null, headers: {}, messageId: `<${m.id}@mail.test>`, inReplyTo: null, references: [], receivedAt: new Date(), providerEmailId: m.id, ...m });
  }
}

describe("hourly inbox check with checks before timeouts and a manual check", () => {
  it("skips between hourly checks, but reads a waiting reply before the T+45 reminder", async () => {
    const { pollMailbox } = await import("@/server/service/mailbox");
    const { advanceTo } = await import("./helpers");
    h = await harness({ mailboxPollIntervalMin: 60 });
    const gm = new FakeGmail();
    h.ctx.transport = gm;
    h.ctx.config.inboundDomain = "";
    const res = await upload(h, await buildRoster([{ id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 }], [{ invite: "INV-001", creator: "C001" }]));
    if (res.kind !== "created") throw new Error(res.kind);
    const thread = gm.sent[0].threadId;

    // Reply arrives at T+10; hourly checks mean nothing reads it at T+10..T+44.
    await advanceTo(h, 10);
    gm.deliver({ id: "r1", from: "riya@creators.test", text: "Can you do 12k?", threadRef: thread, subject: "Re: [INV-001] Glow Serum Launch" });
    await advanceTo(h, 30);
    await advanceTo(h, 44);
    expect(gm.fetchedFull).toEqual([]);
    expect((await state(h, res.accessToken, "INV-001")).state).toBe("AWAITING_FIRST_REPLY");

    // At T+45 the reminder is due: the inbox is read first, so the creator gets the ₹12,000 offer, not a reminder.
    await advanceTo(h, 45);
    expect(gm.fetchedFull).toEqual(["r1"]);
    const toRiya = gm.sent.filter((s) => s.to === "riya@creators.test").map((s) => s.text);
    expect(toRiya.some((t) => t.includes("Just following up"))).toBe(false);
    expect(toRiya.some((t) => t.includes("Glowleaf can offer ₹12,000"))).toBe(true);

    // A manual check reads immediately, regardless of the interval.
    gm.deliver({ id: "r2", from: "riya@creators.test", text: "Yes, deal.", threadRef: thread, subject: "Re: [INV-001] Glow Serum Launch" });
    await advanceTo(h, 50);
    expect(gm.fetchedFull).toEqual(["r1"]);
    const manual = await pollMailbox(h.ctx, { force: true });
    expect(manual).toMatchObject({ ran: true, reason: "manual", ingested: 1 });
    await processDue(h.ctx);
    expect((await state(h, res.accessToken, "INV-001")).state).toBe("CONFIRMED");
  });
});

describe("Gmail mode end to end (fake mailbox, real engine and scheduler)", () => {
  it("sends in-thread, reads only roster mail, confirms from a reply, escalates a bounce, never stores personal mail", async () => {
    h = await harness();
    const gm = new FakeGmail();
    h.ctx.transport = gm;
    h.ctx.config.inboundDomain = "";
    h.ctx.config.mailFrom = "Glowleaf Partnerships <owner@brand.test>";
    h.ctx.config.mailboxPollIntervalMin = 0; // read the inbox on every pass in this test
    const res = await upload(
      h,
      await buildRoster(
        [
          { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 },
          { id: "C002", name: "Arjun Mehta", email: "arjun@creators.test", standard: 8000, max: 12000 },
        ],
        [
          { invite: "INV-001", creator: "C001", manager: "owner@brand.test" },
          { invite: "INV-002", creator: "C002", manager: "owner@brand.test" },
        ],
      ),
    );
    if (res.kind !== "created") throw new Error(res.kind);
    expect(gm.sent.map((s) => [s.to, s.replyTo, s.from])).toEqual([
      ["riya@creators.test", undefined, "Glowleaf Partnerships <owner@brand.test>"],
      ["arjun@creators.test", undefined, "Glowleaf Partnerships <owner@brand.test>"],
    ]);
    const riyaThread = gm.sent[0].threadId;
    expect((await h.db.query("select thread_ref from invitations where invite_id = 'INV-001'")).rows[0].thread_ref).toBe(riyaThread);

    // Personal mail in the same inbox, our own sent copy, the creator's reply and a bounce.
    gm.deliver({ id: "p1", from: "bank@alerts.test", text: "Your statement is ready", threadRef: "t-personal", subject: "Statement" });
    gm.inbox.push({ ...gm.inbox[0], id: gm.sent[0].id, from: "owner@brand.test", text: "copy of our own opening", threadRef: riyaThread });
    gm.deliver({ id: "r1", from: "riya@creators.test", text: "Yes, happy to!\n\nOn Mon, Glowleaf wrote:\n> Can you confirm…", threadRef: riyaThread, subject: "Re: [INV-001] Glow Serum Launch" });
    gm.deliver({ id: "b1", from: "mailer-daemon@googlemail.com", text: "Address not found", threadRef: gm.sent[1].threadId, subject: "Delivery Status Notification (Failure)" });
    await processDue(h.ctx);

    expect((await state(h, res.accessToken, "INV-001")).state).toBe("CONFIRMED");
    expect((await state(h, res.accessToken, "INV-002")).state).toBe("ESCALATED");
    // Agreement continues Riya's thread.
    const agreement = gm.sent.find((s) => s.to === "riya@creators.test" && s.text.includes("that's confirmed"))!;
    expect(agreement.threadRef).toBe(riyaThread);
    // Privacy: the personal message and our own copy were never fetched or stored.
    expect(gm.fetchedFull).toEqual(["r1"]);
    const stored = (await h.db.query("select from_addr from messages where direction = 'IN'")).rows.map((r) => r.from_addr);
    expect(stored).toEqual(["riya@creators.test"]);
    // Summary sent once to the manager mailbox.
    const summary = gm.sent.filter((s) => s.subject === "Creator outreach summary");
    expect(summary.map((s) => s.text)).toEqual(["INV-001 | CONFIRMED | 10000\nINV-002 | ESCALATED | -"]);
    // A second poll changes nothing.
    await processDue(h.ctx);
    expect(gm.fetchedFull).toEqual(["r1"]);
    expect(summaryOf(h)).toHaveLength(0); // the harness test mailbox was not used
  });
});
