import { afterEach, describe, expect, it } from "vitest";
import { buildRoster, type CreatorSpec, type InvitationSpec } from "@/server/workbook/build";
import { advanceTo, harness, reply, state, summaryOf, upload, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const riya: CreatorSpec = { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 };
const arjun: CreatorSpec = { id: "C002", name: "Arjun Mehta", email: "arjun@creators.test", standard: 8000, max: 12000 };

async function start(invs: InvitationSpec[] = [{ invite: "INV-001", creator: "C001" }], creators = [riya], extraHeaders: string[] = []) {
  h = await harness();
  const res = await upload(h, await buildRoster(creators, invs, extraHeaders));
  if (res.kind !== "created") throw new Error(res.kind);
  return res.accessToken;
}

describe("slice 4: rights escalation", () => {
  it("exclusivity request → one ESCALATION [INV-001] to that manager, ESCALATED, no reply to creator", async () => {
    const t = await start([{ invite: "INV-001", creator: "C001", manager: "neha@glowleaf.test" }]);
    await reply(h, t, "INV-001", "Happy to do it, but I'd want this to be exclusive — no other skincare brands for me?");
    const esc = h.mail.to("neha@glowleaf.test").filter((m) => m.subject.startsWith("ESCALATION"));
    expect(esc).toHaveLength(1);
    expect(esc[0].subject).toBe("ESCALATION [INV-001]");
    expect(esc[0].text).toContain("Creator: Riya Kapoor (C001) <riya@creators.test>");
    expect(esc[0].text).toContain("Campaign: Glow Serum Launch");
    expect(esc[0].text).toContain("Deliverables: 1 Reel and 2 Stories");
    expect(esc[0].text).toContain("exclusive");
    expect(esc[0].text).toContain("Fee under discussion: ₹10,000");
    expect(esc[0].text).toContain("Decision needed:");
    expect(h.mail.to("riya@creators.test")).toHaveLength(1); // only the opening
    expect((await state(h, t, "INV-001")).state).toBe("ESCALATED");
    expect(summaryOf(h, "neha@glowleaf.test")[0].text).toBe("INV-001 | ESCALATED | -");
  });

  it("ad reuse request with an acceptable fee in the same message still escalates; fee is not confirmed", async () => {
    const t = await start();
    await reply(h, t, "INV-001", "Yes, ₹10,000 works for me. Can you also run the reel as a paid ad on your page?");
    const inv = await state(h, t, "INV-001");
    expect(inv.state).toBe("ESCALATED");
    expect(inv.acceptedFee).toBeNull();
    expect(h.mail.to("manager@glowleaf.test").filter((m) => m.subject === "ESCALATION [INV-001]")).toHaveLength(1);
    // A later "yes" on the closed thread does not reopen it.
    await reply(h, t, "INV-001", "Yes yes, confirmed!");
    expect((await state(h, t, "INV-001")).state).toBe("ESCALATED");
    expect(h.mail.to("manager@glowleaf.test").filter((m) => m.subject === "ESCALATION [INV-001]")).toHaveLength(1);
  });

  it("an explicitly covered term is answered from the brief, not escalated", async () => {
    const t = await start([{ invite: "INV-001", creator: "C001", extra: { usage_rights: "Organic posting on your own handle only; no paid ad usage" } }], [riya], ["usage_rights"]);
    await reply(h, t, "INV-001", "Will you be using my content in ads?");
    const msgs = h.mail.to("riya@creators.test");
    expect(msgs[1].text).toContain("On using your content in ads, the brief says: Organic posting on your own handle only; no paid ad usage");
    expect((await state(h, t, "INV-001")).state).toBe("AWAITING_OFFER_ACCEPTANCE");
    expect(h.mail.to("manager@glowleaf.test").filter((m) => m.subject.startsWith("ESCALATION"))).toHaveLength(0);
    await reply(h, t, "INV-001", "Ok, sounds good. Yes!");
    expect((await state(h, t, "INV-001")).state).toBe("CONFIRMED");
  });
});

describe("slice 4: decline vs opt-out", () => {
  it("campaign-only decline does not suppress the creator for later campaigns", async () => {
    const t = await start();
    await reply(h, t, "INV-001", "Thanks, but I'll pass on this one.");
    expect((await state(h, t, "INV-001")).state).toBe("DECLINED");
    expect((await h.db.query("select count(*)::int c from suppressions")).rows[0].c).toBe(0);
  });

  it("global opt-out during a pending reminder: suppression first, reminder cancelled, no acknowledgement, other campaign closed", async () => {
    h = await harness();
    const wb1 = await buildRoster([riya, arjun], [{ invite: "INV-001", creator: "C001" }, { invite: "INV-002", creator: "C002" }]);
    const r1 = await upload(h, wb1, { fileName: "march.xlsx" });
    const wb2 = await buildRoster([riya], [{ invite: "INV-001", creator: "C001", campaign: "Night Cream Drop" }]);
    const r2 = await upload(h, wb2, { fileName: "april.xlsx" });
    if (r1.kind !== "created" || r2.kind !== "created") throw new Error("upload");
    // Reminder time reached for both runs; reminders queued then a stop arrives before dispatch.
    h.clock.set(new Date(new Date(r1.receivedAt).getTime() + 46 * 60_000));
    const { runDueReminders } = await import("@/server/service/scheduler");
    await runDueReminders(h.ctx);
    expect((await h.db.query("select count(*)::int c from messages where kind = 'REMINDER' and status = 'QUEUED' and to_addr = 'riya@creators.test'")).rows[0].c).toBe(2);
    await reply(h, r1.accessToken, "INV-001", "Please don't email me again.");
    expect((await h.db.query("select email from suppressions")).rows).toEqual([{ email: "riya@creators.test" }]);
    expect((await h.db.query("select count(*)::int c from messages where kind = 'REMINDER' and status = 'CANCELLED' and to_addr = 'riya@creators.test'")).rows[0].c).toBe(2);
    expect(h.mail.to("riya@creators.test")).toHaveLength(2); // two openings, nothing after the stop
    expect((await state(h, r1.accessToken, "INV-001")).state).toBe("DECLINED");
    expect((await state(h, r1.accessToken, "INV-001")).finalReason).toBe("opted out");
    expect((await state(h, r2.accessToken, "INV-001")).state).toBe("DECLINED");
    expect(summaryOf(h).map((s) => s.text)).toContain("INV-001 | DECLINED | -");
    // Arjun still gets his reminder.
    expect(h.mail.to("arjun@creators.test")).toHaveLength(2);
  });

  it("a later upload containing a suppressed creator never contacts them", async () => {
    const t = await start();
    await reply(h, t, "INV-001", "unsubscribe");
    const again = await upload(h, await buildRoster([riya, arjun], [{ invite: "INV-001", creator: "C001" }, { invite: "INV-002", creator: "C002" }]), { confirmNew: true });
    if (again.kind !== "created") throw new Error(again.kind);
    expect(h.mail.to("riya@creators.test")).toHaveLength(1);
    const inv = await state(h, again.accessToken, "INV-001");
    expect(inv.state).toBe("DECLINED");
    expect(inv.finalReason).toBe("opted out earlier; not contacted");
    expect(h.mail.to("arjun@creators.test")).toHaveLength(1);
  });

  it("an opt-out on an already closed thread suppresses future contact but keeps the outcome", async () => {
    const t = await start();
    await reply(h, t, "INV-001", "Yes, happy to!");
    expect((await state(h, t, "INV-001")).state).toBe("CONFIRMED");
    await reply(h, t, "INV-001", "Actually please stop contacting me.");
    expect((await state(h, t, "INV-001")).state).toBe("CONFIRMED");
    expect((await h.db.query("select count(*)::int c from suppressions where email = 'riya@creators.test'")).rows[0].c).toBe(1);
    await advanceTo(h, 300);
    expect(summaryOf(h)).toHaveLength(1);
  });
});
