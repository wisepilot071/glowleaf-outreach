import { afterEach, describe, expect, it } from "vitest";
import { injectReply } from "@/server/service/testkit";
import { processDue } from "@/server/service/scheduler";
import { buildRoster } from "@/server/workbook/build";
import { advanceTo, harness, reply, state, summaryOf, upload, view, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const creators = [
  { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 },
  { id: "C002", name: "Arjun Mehta", email: "arjun@creators.test", standard: 8000, max: 12000 },
  { id: "C003", name: "Sana Iyer", email: "sana@creators.test", standard: 9000, max: 13000 },
];

async function start(n = 3) {
  h = await harness();
  const res = await upload(h, await buildRoster(creators.slice(0, n), creators.slice(0, n).map((c, i) => ({ invite: `INV-00${i + 1}`, creator: c.id }))));
  if (res.kind !== "created") throw new Error(res.kind);
  return res.accessToken;
}

describe("slice 5: silence and the two-hour deadline", () => {
  it("one reminder exactly at T+45 to silent creators only; NO_RESPONSE at T+105; summary well within 2h", async () => {
    const t = await start();
    await advanceTo(h, 10);
    await reply(h, t, "INV-002", "What's the deadline?");
    await advanceTo(h, 44.9);
    expect(h.mail.to("riya@creators.test")).toHaveLength(1);
    await advanceTo(h, 45);
    expect(h.mail.to("riya@creators.test")).toHaveLength(2);
    expect(h.mail.to("riya@creators.test")[1].text).toContain("Just following up");
    expect(h.mail.to("arjun@creators.test").map((m) => m.text).some((x) => x.includes("Just following up"))).toBe(false);
    await advanceTo(h, 80);
    expect(h.mail.to("riya@creators.test")).toHaveLength(2); // never a second reminder
    await advanceTo(h, 104.9);
    expect(summaryOf(h)).toHaveLength(0);
    await advanceTo(h, 105);
    const s = summaryOf(h);
    expect(s).toHaveLength(1);
    expect(s[0].text).toBe("INV-001 | NO_RESPONSE | -\nINV-002 | NO_RESPONSE | -\nINV-003 | NO_RESPONSE | -");
    const v = await view(h, t);
    expect(v.invitations.find((i) => i.inviteId === "INV-002")?.finalReason).toBe("no response to follow-up");
    expect(v.invitations.find((i) => i.inviteId === "INV-001")?.finalReason).toBe("no reply to the invitation or the reminder");
    expect(new Date(v.summaries[0].sentAt!).getTime() - new Date(v.receivedAt).getTime()).toBeLessThanOrEqual(120 * 60_000);
  });

  it("silence after a max counter → NO_RESPONSE, and no initial-outreach reminder after engagement", async () => {
    const t = await start(1);
    await reply(h, t, "INV-001", "I need 20k");
    await advanceTo(h, 60);
    expect(h.mail.to("riya@creators.test").map((m) => m.text).some((x) => x.includes("Just following up"))).toBe(false);
    await advanceTo(h, 105);
    expect(summaryOf(h)[0].text).toBe("INV-001 | NO_RESPONSE | -");
  });

  it("two unclear replies close as DECLINED", async () => {
    const t = await start(1);
    await reply(h, t, "INV-001", "hmm maybe");
    expect((await state(h, t, "INV-001")).state).toBe("AWAITING_CLARIFICATION");
    await reply(h, t, "INV-001", "possibly, not sure");
    expect(summaryOf(h)[0].text).toBe("INV-001 | DECLINED | -");
  });

  it("all invitations closing early sends the summary immediately", async () => {
    const t = await start(2);
    await advanceTo(h, 3);
    await reply(h, t, "INV-001", "Yes!");
    expect(summaryOf(h)).toHaveLength(0);
    await reply(h, t, "INV-002", "Not interested, thanks");
    expect(summaryOf(h)).toHaveLength(1);
    expect((await view(h, t)).completedAt).toBe(new Date(new Date("2026-11-29T04:30:00.000Z").getTime() + 3 * 60_000).toISOString());
  });

  it("a timely reply stored before the cutoff is processed before the timeout", async () => {
    const t = await start(1);
    await advanceTo(h, 104);
    // The reply is stored but its processing crashes (simulated by inserting it unprocessed).
    await h.db.query(
      `insert into messages (id, direction, kind, audience, dedupe_key, to_addr, from_addr, subject, body_text, status, received_at, raw, created_at)
       select gen_random_uuid(), 'IN', 'REPLY', 'CREATOR', 'in:crashed-1', 'reply+' || reply_token || '@inbound.glowleaf.test', creator_email, 'Re: [INV-001] Glow Serum Launch', 'Yes, confirmed', 'RECEIVED', $1, $2, $1
       from invitations where invite_id = 'INV-001'`,
      [h.clock.now(), JSON.stringify({ to: [], headers: {} })],
    );
    await h.db.query("update messages set raw = jsonb_build_object('to', jsonb_build_array(to_addr), 'headers', '{}'::jsonb) where dedupe_key = 'in:crashed-1'");
    await advanceTo(h, 106);
    expect(summaryOf(h)[0].text).toBe("INV-001 | CONFIRMED | 10000");
  });

  it("a reply racing the cutoff job is decided exactly once", async () => {
    const t = await start(1);
    h.clock.set(new Date(new Date("2026-11-29T04:30:00.000Z").getTime() + 105 * 60_000));
    await Promise.all([processDue(h.ctx), injectReply(h.ctx, { runToken: t, inviteId: "INV-001", text: "yes" })]);
    await processDue(h.ctx);
    const s = summaryOf(h);
    expect(s).toHaveLength(1);
    expect(["INV-001 | CONFIRMED | 10000", "INV-001 | NO_RESPONSE | -"]).toContain(s[0].text);
    const inv = await state(h, t, "INV-001");
    expect(s[0].text.includes(inv.state)).toBe(true);
  });

  it("late reply after the report is final is preserved without resuming negotiation", async () => {
    const t = await start(1);
    await advanceTo(h, 45);
    await advanceTo(h, 105);
    await reply(h, t, "INV-001", "Sorry for the delay — yes, happy to!");
    expect((await state(h, t, "INV-001")).state).toBe("NO_RESPONSE");
    const late = (await h.db.query("select kind from messages where direction = 'IN'")).rows;
    expect(late).toEqual([{ kind: "LATE_REPLY" }]);
    expect(h.mail.to("riya@creators.test")).toHaveLength(2); // opening + reminder only
    expect(summaryOf(h)).toHaveLength(1);
  });

  it("an out-of-office reply does not count as a response", async () => {
    const t = await start(1);
    await reply(h, t, "INV-001", "I am out of the office until Monday with limited access to email.", { subject: "Automatic reply: [INV-001] Glow Serum Launch" });
    await advanceTo(h, 45);
    expect(h.mail.to("riya@creators.test")).toHaveLength(2); // reminder still sent
    await advanceTo(h, 105);
    expect(summaryOf(h)[0].text).toBe("INV-001 | NO_RESPONSE | -");
  });
});
