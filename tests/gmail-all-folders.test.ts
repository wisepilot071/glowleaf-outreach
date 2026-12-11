import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { GmailTransport, loadGmailAccount, saveGmailAccount } from "@/server/mail/gmail";
import type { MailboxMeta, MailboxReader, MailTransport, OutboundEmail, ReceivedEmail, SendResult } from "@/server/mail/transport";
import { keyFrom } from "@/server/secretbox";
import { pollMailbox } from "@/server/service/mailbox";
import { processDue } from "@/server/service/scheduler";
import { buildRoster } from "@/server/workbook/build";
import { harness, state, upload, type Harness } from "./helpers";

/** Replies must be found wherever Gmail put them: Spam, Trash, archived mail or any label, not only the Inbox. */
const KEY = keyFrom(crypto.randomBytes(32).toString("hex"));
let h: Harness;
afterEach(async () => h?.close());

describe("Gmail listing covers every folder", () => {
  it("lists without in:inbox and asks Gmail to include Spam and Trash; metadata carries the labels", async () => {
    const urls: string[] = [];
    h = await harness();
    const now = new Date("2026-12-11T09:00:00Z");
    await saveGmailAccount(h.db, KEY, { email: "owner@brand.test", refreshToken: "1//rt", accessToken: "at", expiresAt: new Date(now.getTime() + 3_600_000), scopes: "gmail.send gmail.readonly", now });
    const t = new GmailTransport({
      db: h.db, key: KEY, client: { clientId: "c", clientSecret: "s" }, account: (await loadGmailAccount(h.db))!, now: () => now,
      fetchImpl: async (url) => {
        const u = String(url);
        urls.push(u);
        if (u.includes("/messages?q=")) return new Response(JSON.stringify({ messages: [{ id: "m1" }] }));
        if (u.includes("/messages/m1?format=metadata"))
          return new Response(JSON.stringify({ id: "m1", threadId: "t1", labelIds: ["SPAM"], payload: { headers: [{ name: "From", value: "Riya <riya@creators.test>" }, { name: "Subject", value: "Re: [INV-001] X" }] } }));
        return new Response("{}", { status: 404 });
      },
    });
    expect(await t.mailbox.listInboxIds()).toEqual(["m1"]);
    const list = decodeURIComponent(urls.find((u) => u.includes("/messages?q="))!);
    expect(list).not.toContain("in:inbox");
    expect(list).toContain("includeSpamTrash=true");
    expect(await t.mailbox.getMeta("m1")).toMatchObject({ id: "m1", threadRef: "t1", from: "riya@creators.test", labels: ["SPAM"] });
  });
});

class FolderGmail implements MailTransport {
  readonly name = "gmail";
  readonly deliveryEvents = false;
  sent: (OutboundEmail & { id: string; threadId: string })[] = [];
  mail: (ReceivedEmail & { id: string; labels: string[] })[] = [];
  fetchedFull: string[] = [];
  private n = 0;
  readonly mailbox: MailboxReader = {
    listInboxIds: async () => this.mail.map((m) => m.id).reverse(),
    getMeta: async (id): Promise<MailboxMeta> => {
      const m = this.mail.find((x) => x.id === id)!;
      return { id, threadRef: m.threadRef ?? null, from: m.from, subject: m.subject, labels: m.labels };
    },
    getFull: async (id) => {
      this.fetchedFull.push(id);
      return { ...this.mail.find((x) => x.id === id)!, providerEmailId: `gmail:${id}` };
    },
  };
  async send(e: OutboundEmail): Promise<SendResult> {
    const id = `g${++this.n}`;
    const threadId = e.threadRef ?? `t-${e.to}`;
    this.sent.push({ ...e, id, threadId });
    return { ok: true, providerId: id, threadRef: threadId, rfcMessageId: `<${e.idempotencyKey}@brand.test>` };
  }
  put(m: { id: string; from: string; text: string; threadRef: string; labels: string[] }) {
    this.mail.push({ to: ["owner@brand.test"], subject: "Re: [INV-001] Glow Serum Launch", html: null, headers: {}, messageId: `<${m.id}@mail.test>`, inReplyTo: null, references: [], receivedAt: new Date(), providerEmailId: m.id, ...m });
  }
}

async function start() {
  h = await harness();
  const gm = new FolderGmail();
  h.ctx.transport = gm;
  h.ctx.config.inboundDomain = "";
  const res = await upload(h, await buildRoster([{ id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 }], [{ invite: "INV-001", creator: "C001" }]));
  if (res.kind !== "created") throw new Error(res.kind);
  return { gm, token: res.accessToken, thread: gm.sent[0].threadId };
}

describe("replies outside the Inbox are read", () => {
  it.each([["SPAM"], ["TRASH"], ["CATEGORY_PROMOTIONS"], []])("a 'yes' with labels %j confirms the deal", async (...labels) => {
    const { gm, token, thread } = await start();
    gm.put({ id: "r1", from: "riya@creators.test", text: "Yes, happy to do it.", threadRef: thread, labels: labels as string[] });
    await pollMailbox(h.ctx, { force: true });
    await processDue(h.ctx);
    expect((await state(h, token, "INV-001")).state).toBe("CONFIRMED");
  });

  it("mail that only sits in Sent (written by the mailbox owner, never received) is not read as a reply", async () => {
    const { gm, token, thread } = await start();
    gm.put({ id: "s1", from: "riya@creators.test", text: "Yes", threadRef: thread, labels: ["SENT"] });
    await pollMailbox(h.ctx, { force: true });
    expect(gm.fetchedFull).toEqual([]);
    expect((await state(h, token, "INV-001")).state).toBe("AWAITING_FIRST_REPLY");
  });

  it("a reply the owner sent to their own plus address (labels SENT + INBOX) is read", async () => {
    const { gm, token, thread } = await start();
    gm.put({ id: "s2", from: "riya@creators.test", text: "Yes", threadRef: thread, labels: ["SENT", "INBOX"] });
    await pollMailbox(h.ctx, { force: true });
    await processDue(h.ctx);
    expect((await state(h, token, "INV-001")).state).toBe("CONFIRMED");
  });
});
