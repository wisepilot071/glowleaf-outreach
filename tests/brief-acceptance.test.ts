/**
 * The case brief, sentence by sentence, run through the real path:
 * Excel upload → validation → outbox → (test) mailbox → creator reply → decision → reminder/cutoff → manager mail.
 * Each `it` quotes the sentence it proves.
 */
import { afterEach, describe, expect, it } from "vitest";
import { dispatchOutbox } from "@/server/service/outbox";
import { buildRoster, buildWorkbook } from "@/server/workbook/build";
import { advanceTo, harness, reply, state, summaryOf, upload, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const MANAGER = "manager@glowleaf.test";
const creator = (n: number, standard: number, max: number) => ({
  id: `C00${n}`,
  name: ["", "Riya Kapoor", "Arjun Mehta", "Sana Iyer", "Kabir Shah", "Meera Nair", "Dev Rao", "Zoya Khan"][n],
  email: `c${n}@creators.test`,
  standard,
  max,
});
const inv = (n: number) => ({ invite: `INV-00${n}`, creator: `C00${n}` });

async function start(creators: ReturnType<typeof creator>[]) {
  h = await harness();
  const res = await upload(h, await buildRoster(creators, creators.map((_, i) => inv(i + 1))));
  if (res.kind !== "created") throw new Error(res.kind);
  return res.accessToken;
}

describe("Brief: what the owner expects to see (the four-line example)", () => {
  it("INV-001 CONFIRMED 12000 · INV-002 DECLINED · INV-003 NO_RESPONSE · INV-004 ESCALATED, one summary within two hours", async () => {
    const t = await start([creator(1, 10000, 14000), creator(2, 8000, 12000), creator(3, 9000, 13000), creator(4, 11000, 15000)]);

    // "Each creator is offered the standard fee that is on file for them."
    for (const [n, std, max] of [[1, "₹10,000", "14,000"], [2, "₹8,000", "12,000"], [3, "₹9,000", "13,000"], [4, "₹11,000", "15,000"]] as const) {
      const opening = h.mail.to(`c${n}@creators.test`)[0];
      expect(opening.text).toContain(`The fee is ${std} for 1 Reel and 2 Stories`);
      expect(opening.text).not.toContain(max); // the private maximum is never shown in the invitation
    }

    // "A creator who asks for more than that, up to their approved maximum, can be agreed to."
    // "A deal exists only when a creator has clearly said yes to a specific fee."
    await reply(h, t, "INV-001", "Could you do ₹12,000 for this?");
    expect((await state(h, t, "INV-001")).state).toBe("AWAITING_OFFER_ACCEPTANCE"); // offered, not yet a deal
    expect(h.mail.to("c1@creators.test")[1].text).toContain("Glowleaf can offer ₹12,000");
    await reply(h, t, "INV-001", "Yes");
    expect((await state(h, t, "INV-001")).state).toBe("CONFIRMED");

    // "If a creator asks for more than their maximum, the system may come back once with the maximum, and must not go
    //  beyond it, whatever the creator says about their audience or their other offers. If the creator still wants more,
    //  the answer is a polite no."
    await reply(h, t, "INV-002", "My audience is 2 million and another brand offered me ₹30,000, so I need ₹20,000.");
    expect((await state(h, t, "INV-002")).state).toBe("AWAITING_COUNTER_RESPONSE");
    await reply(h, t, "INV-002", "My followers love me. I still want ₹20,000.");
    expect((await state(h, t, "INV-002")).state).toBe("DECLINED");
    const toArjun = h.mail.to("c2@creators.test");
    expect(toArjun.filter((m) => /₹12,000 for 1 Reel/.test(m.text))).toHaveLength(1); // the maximum, once
    expect(toArjun.at(-1)!.text).toContain("we won't be able to go ahead together this time"); // polite no
    expect(toArjun.map((m) => m.text).join("\n")).not.toMatch(/₹(2[0-9]|30),000 for/); // never the creator's higher figure

    // "If a creator asks for exclusivity, or for the right to reuse their content in ads, and the brief doesn't mention it,
    //  the system should neither agree to it nor turn it down. That is the manager's call, and she should hear about it."
    // "The manager is told about each invitation that needs her decision in a separate email with the subject ESCALATION [INV-004]."
    await reply(h, t, "INV-004", "₹11,000 is fine if I can be your exclusive creator and you don't work with others.");
    expect((await state(h, t, "INV-004")).state).toBe("ESCALATED");
    expect(h.mail.to("c4@creators.test")).toHaveLength(1); // only the invitation: nothing agreed or refused
    const escalations = h.mail.to(MANAGER).filter((m) => m.subject.startsWith("ESCALATION"));
    expect(escalations.map((m) => m.subject)).toEqual(["ESCALATION [INV-004]"]);
    expect(escalations[0].text).toContain("Nothing has been agreed or refused");

    // "A creator who hasn't replied gets one reminder. If there is still no reply, they are marked as no response and not contacted again."
    await advanceTo(h, 45);
    expect(h.mail.to("c3@creators.test").map((m) => m.subject)).toEqual(["[INV-003] Glow Serum Launch", "[INV-003] Glow Serum Launch"]);
    await advanceTo(h, 90);
    expect(h.mail.to("c3@creators.test")).toHaveLength(2); // still one reminder only
    expect(summaryOf(h)).toHaveLength(0); // INV-003 is not dealt with yet
    await advanceTo(h, 105);
    expect((await state(h, t, "INV-003")).state).toBe("NO_RESPONSE");

    // "When all invitations have been dealt with ... within two hours of the upload, she gets one email with the subject
    //  Creator outreach summary. It has one line per invitation, in this form"
    const summary = summaryOf(h);
    expect(summary).toHaveLength(1);
    expect(summary[0].text).toBe(["INV-001 | CONFIRMED | 12000", "INV-002 | DECLINED | -", "INV-003 | NO_RESPONSE | -", "INV-004 | ESCALATED | -"].join("\n"));

    // ... "and not contacted again": a late reply gets nothing back, and no second summary.
    await reply(h, t, "INV-003", "Sorry, just saw this. Yes!");
    expect(h.mail.to("c3@creators.test")).toHaveLength(2);
    await advanceTo(h, 120);
    expect(summaryOf(h)).toHaveLength(1);

    // "Every email the system sends should start its subject with the invite ID, for example [INV-001]"
    // (the brief itself names the two manager subjects: "ESCALATION [INV-004]" and "Creator outreach summary").
    for (const m of h.mail.sent) {
      if (m.to === MANAGER) expect(m.subject === "Creator outreach summary" || /^ESCALATION \[INV-\d{3}\]$/.test(m.subject)).toBe(true);
      else expect(m.subject).toMatch(/^\[INV-\d{3}\] /);
    }
  });

  it("the summary goes out as soon as every invitation is dealt with, before two hours", async () => {
    const t = await start([creator(1, 10000, 14000), creator(2, 8000, 12000)]);
    await reply(h, t, "INV-001", "Yes, happy to take this on!");
    await advanceTo(h, 10);
    expect(summaryOf(h)).toHaveLength(0);
    await reply(h, t, "INV-002", "No thanks, not for me.");
    const s = summaryOf(h);
    expect(s).toHaveLength(1);
    expect(s[0].text).toBe("INV-001 | CONFIRMED | 10000\nINV-002 | DECLINED | -");
  });
});

describe("Brief: the manager reviews escalated creators; the summary is only the result lines", () => {
  it("ESCALATION email names the creator and links to the manager's own view; the run page lists who needs a decision", async () => {
    h = await harness({ appBaseUrl: "https://glowleaf.example/" });
    const res = await upload(h, await buildRoster([creator(1, 10000, 14000), creator(4, 11000, 15000)], [inv(1), { invite: "INV-004", creator: "C004" }]));
    if (res.kind !== "created") throw new Error(res.kind);
    await reply(h, res.accessToken, "INV-004", "₹11,000 is fine if I can be your exclusive creator.");
    const esc = h.mail.to(MANAGER).find((m) => m.subject === "ESCALATION [INV-004]")!;
    expect(esc.text).toContain("Creator: Kabir Shah (C004) <c4@creators.test>");
    expect(esc.text).toContain('Creator\'s words:\n"₹11,000 is fine if I can be your exclusive creator."');
    const link = /Review this creator and the full conversation: (https:\/\/glowleaf\.example\/runs\/[A-Za-z0-9_-]+)\n\nDecision needed:/.exec(esc.text);
    expect(link).not.toBeNull();
    // The link opens the manager's scoped view, which lists the creator to review.
    const token = link![1].split("/runs/")[1];
    const { getRunView } = await import("@/server/service/view");
    const v = await getRunView(h.ctx, token);
    expect(v?.scope).toBe("manager");
    expect(v?.needsDecision).toEqual([
      expect.objectContaining({ inviteId: "INV-004", creatorName: "Kabir Shah", reason: "rights question: exclusivity", creatorWords: "₹11,000 is fine if I can be your exclusive creator.", feeUnderDiscussion: "₹11,000" }),
    ]);

    // Summary: exactly one line per invitation, nothing else (no conversation, no links).
    await reply(h, res.accessToken, "INV-001", "Yes");
    const s = summaryOf(h);
    expect(s).toHaveLength(1);
    expect(s[0].text).toBe("INV-001 | CONFIRMED | 10000\nINV-004 | ESCALATED | -");
  });
});

describe("Brief: the remaining rules", () => {
  it('"asks for ... the right to reuse their content in ads" (not in the brief) → escalated, no reply to the creator', async () => {
    const t = await start([creator(1, 10000, 14000)]);
    await reply(h, t, "INV-001", "Yes, ₹10,000 works, but you'd need to whitelist my reel and run it as a paid ad.");
    expect((await state(h, t, "INV-001")).state).toBe("ESCALATED");
    expect(h.mail.to("c1@creators.test")).toHaveLength(1);
    expect(h.mail.to(MANAGER).map((m) => m.subject)).toContain("ESCALATION [INV-001]");
  });

  it('"If a reply is unclear, the system asks once for clarification, and if it\'s still unclear it treats the reply as a no."', async () => {
    const t = await start([creator(1, 10000, 14000)]);
    await reply(h, t, "INV-001", "hmm, maybe?");
    expect((await state(h, t, "INV-001")).state).toBe("AWAITING_CLARIFICATION");
    expect(h.mail.to("c1@creators.test")).toHaveLength(2); // one clarification
    await reply(h, t, "INV-001", "not sure, possibly");
    expect((await state(h, t, "INV-001")).state).toBe("DECLINED");
    expect(h.mail.to("c1@creators.test")).toHaveLength(2); // no second clarification
    expect(summaryOf(h)[0].text).toBe("INV-001 | DECLINED | -");
  });

  it('"A deal exists only when a creator has clearly said yes to a specific fee."', async () => {
    const t = await start([creator(1, 10000, 14000)]);
    await reply(h, t, "INV-001", "Yes, I'm interested!");
    expect((await state(h, t, "INV-001")).state).not.toBe("CONFIRMED");
    await reply(h, t, "INV-001", "Yes, happy to do it for ₹10,000.");
    const s = await state(h, t, "INV-001");
    expect(s.state).toBe("CONFIRMED");
    expect(s.acceptedFee).toBe("₹10,000");
  });

  it('"A creator who asks not to be emailed again is not emailed again." (also in later uploads)', async () => {
    const t = await start([creator(1, 10000, 14000)]);
    await reply(h, t, "INV-001", "Please stop emailing me.");
    expect((await state(h, t, "INV-001")).state).toBe("DECLINED");
    await advanceTo(h, 46);
    expect(h.mail.to("c1@creators.test")).toHaveLength(1); // no acknowledgement, no reminder
    const again = await upload(h, await buildRoster([creator(1, 10000, 14000)], [{ invite: "INV-009", creator: "C001", campaign: "Night Cream Drop" }]));
    expect(again.kind).toBe("created");
    await advanceTo(h, 200);
    expect(h.mail.to("c1@creators.test")).toHaveLength(1);
  });
});

describe('Brief: "If the file is incomplete or doesn\'t make sense ... the manager should be told clearly what\'s wrong, and nothing should go out to creators."', () => {
  async function rejected(buffer: Buffer) {
    h = await harness();
    const res = await upload(h, buffer);
    expect(res.kind).toBe("invalid");
    await dispatchOutbox(h.ctx);
    expect(h.mail.sent.filter((m) => m.to.endsWith("@creators.test"))).toHaveLength(0);
    return res.kind === "invalid" ? res : null;
  }
  const notice = () => h.mail.to(MANAGER).filter((m) => m.subject.startsWith("Roster upload needs corrections"));

  it("a missing sheet", async () => {
    const res = await rejected(
      await buildWorkbook([
        {
          name: "Invitations",
          headers: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
          rows: [["INV-001", "C001", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", MANAGER]],
        },
      ]),
    );
    expect(res!.errors.map((e) => e.text)).toContain('Workbook — sheet "Creators" is missing');
    expect(notice()).toHaveLength(1);
    expect(notice()[0].text).toContain('sheet "Creators" is missing');
  });

  it("an invitation for a creator who isn't on the list", async () => {
    await rejected(await buildRoster([creator(1, 10000, 14000)], [inv(1), { invite: "INV-002", creator: "C009" }]));
    expect(notice()[0].text).toContain("Invitations, row 3 — creator_id C009 does not exist in Creators");
  });

  it("a creator with no email", async () => {
    await rejected(await buildRoster([{ ...creator(1, 10000, 14000), email: null }], [inv(1)]));
    expect(notice()[0].text).toContain("creator C001 has no email address");
  });

  it("an invitation with no manager email (the other rows' manager is told)", async () => {
    await rejected(await buildRoster([creator(1, 10000, 14000), creator(2, 8000, 12000)], [inv(1), { ...inv(2), manager: null }]));
    expect(notice()[0].text).toContain("Invitations, row 3 — invitation INV-002 has no manager email");
  });
});
