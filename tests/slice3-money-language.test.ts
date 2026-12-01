import { afterEach, describe, expect, it } from "vitest";
import { assertDecisionAllowed, decide, InvariantViolation } from "@/server/engine/decide";
import { readReply } from "@/server/engine/interpret";
import type { InvitationState, NegotiationView } from "@/server/engine/types";
import { formatInr, formatPlain, parseRosterAmountText, rupeesNumberToPaise } from "@/server/money";
import { buildRoster } from "@/server/workbook/build";
import { harness, reply, state, summaryOf, upload, type Harness } from "./helpers";

const R = (rupees: number) => rupees * 100;

function view(over: Partial<NegotiationView> = {}): NegotiationView {
  return {
    state: "AWAITING_FIRST_REPLY" as InvitationState,
    standardFeePaise: R(10000),
    maxFeePaise: R(14000),
    currentOfferPaise: R(10000),
    counterUsed: false,
    stepOffersUsed: 0,
    clarificationUsed: false,
    creatorReplied: false,
    brief: {
      inviteId: "INV-001",
      creatorName: "Riya Kapoor",
      campaign: "Glow Serum Launch",
      deliverables: "1 Reel and 2 Stories",
      postDeadline: "2026-12-15",
      product: null,
      brief: null,
      exclusivityTerms: null,
      usageTerms: null,
    },
    ...over,
  };
}

function decideText(text: string, over: Partial<NegotiationView> = {}) {
  const v = view(over);
  const o = readReply({ subject: "Re: [INV-001] Glow Serum Launch", text, html: null, headers: {} }, { currentOfferPaise: v.currentOfferPaise, standardFeePaise: v.standardFeePaise, maxFeePaise: v.maxFeePaise });
  const d = decide(v, o);
  assertDecisionAllowed(v, d);
  return { o, d };
}

describe("money helpers", () => {
  it("formats and converts strictly", () => {
    expect(formatInr(R(10000))).toBe("₹10,000");
    expect(formatInr(R(100000))).toBe("₹1,00,000");
    expect(formatInr(1_000_050)).toBe("₹10,000.50");
    expect(formatPlain(R(12000))).toBe("12000");
    expect(formatPlain(1_200_050)).toBe("12000.50");
    expect(parseRosterAmountText("Rs. 14,000")).toBe(R(14000));
    expect(parseRosterAmountText("1,00,000")).toBe(R(100000));
    expect(() => parseRosterAmountText("14k")).toThrow();
    expect(() => rupeesNumberToPaise(Number.NaN)).toThrow();
    expect(() => rupeesNumberToPaise(Infinity)).toThrow();
    expect(() => rupeesNumberToPaise(10.001)).toThrow();
  });
});

describe("required acceptance examples (case brief)", () => {
  it('"Would ₹12,000 work?" → offer ₹12,000 and wait for a yes', () => {
    expect(decideText("Would ₹12,000 work?").d).toMatchObject({ type: "OFFER", feePaise: R(12000) });
  });
  it('"I confirm I\'ll deliver the Reel and two Stories by the deadline for ₹12,000" → confirm at ₹12,000', () => {
    expect(decideText("I confirm I'll deliver the Reel and two Stories by the deadline for ₹12,000").d).toMatchObject({ type: "CONFIRM", feePaise: R(12000), basis: "COMMITTED_AMOUNT" });
  });
  it('"I usually charge ₹18,000, but yes to your ₹10,000 offer" → confirm at ₹10,000', () => {
    expect(decideText("I usually charge ₹18,000, but yes to your ₹10,000 offer").d).toMatchObject({ type: "CONFIRM", feePaise: R(10000), basis: "ACCEPTED_OFFER" });
  });
  it('"₹10,000 works if you can use my footage in paid ads for six months" → escalate (brief silent on usage)', () => {
    expect(decideText("₹10,000 works if you can use my footage in paid ads for six months").d).toMatchObject({ type: "ESCALATE", topics: ["AD_USAGE"] });
  });
});

describe("regression: real replies from the live LIVE-002 test (2026-12-01)", () => {
  // Exact text as received through Resend (Gmail, hard-wrapped at ~76 columns, quoted history below).
  const proposal =
    "Hi Glowleaf Partnerships,\n\nThank you for reaching out about the Glow Serum Launch.\n\nI would be happy to collaborate on this campaign. However, considering the\ndeliverable of 1 Reel and 2 Stories, I would like to propose a fee of\n₹12,000 for the work.\n\nPlease let me know if this works for you so we can move forward.\n\nBest regards,\nSagar\n\n\nOn Tue, Dec 1, 2026 at 10:51 AM Glowleaf Partnerships <onboarding@resend.dev>\nwrote:\n\n> Hi Live,\n> Glowleaf would love to work with you on Glow Serum Launch. The fee is ₹10,000\n> Can you confirm that you're happy to take this on for ₹10,000?\n";
  const acceptance =
    "Hi Glowleaf Partnerships,\n\nThank you for agreeing to the revised rate of ₹12,000. Yes, I am happy to\ntake this on for 1 Reel and 2 Stories to be posted by 15 December 2026.\n\nPlease let me know the next steps to get started.\n\nBest regards,\nSagar Choudhary\n\n\nOn Tue, Dec 1, 2026 at 10:54 AM Glowleaf Partnerships <onboarding@resend.dev>\nwrote:\n\n> Hi Live,\n>\n> Thanks for getting back to us. Glowleaf can offer ₹12,000 for 1 Reel and 2\n> Stories, to be posted by 15 December 2026.\n>\n> Can you confirm that you're happy to take this on for ₹12,000? A simple\n> yes is enough.\n";

  it("a proposal of ₹12,000 against a ₹10,000 offer → offer ₹12,000 (no confirmation yet)", () => {
    const { o, d } = decideText(proposal);
    expect(o.amounts.map((a) => [a.paise, a.role])).toEqual([[R(12000), "ASK"]]);
    expect(d).toMatchObject({ type: "OFFER", feePaise: R(12000) });
  });

  it("'Thank you for agreeing to the revised rate of ₹12,000. Yes, I am happy to take this on…' → CONFIRMED ₹12,000", () => {
    const offered = { state: "AWAITING_OFFER_ACCEPTANCE" as InvitationState, currentOfferPaise: R(12000), creatorReplied: true };
    const { o, d } = decideText(acceptance, offered);
    expect(o.amounts.map((a) => [a.paise, a.role])).toEqual([[R(12000), "OFFER_REF"]]);
    expect(o.commitment).toBe(true);
    expect(d).toMatchObject({ type: "CONFIRM", feePaise: R(12000), basis: "ACCEPTED_OFFER" });
  });

  it("a reply with only quoted history (live LIVE-003, Gmail) is ignored and does not use the clarification", () => {
    const emptyReply =
      "On Tue, Dec 1, 2026 at 11:42 AM Glowleaf Partnerships <\nowner@brand.test> wrote:\n\n> Hi Live,\n>\n> Glowleaf would love to work with you on Glow Serum Launch. The fee is ₹10,000\n> Can you confirm that you're happy to take this on for ₹10,000?\n";
    const { o, d } = decideText(emptyReply);
    expect(o.authoredText).toBe("");
    expect(d.type).toBe("IGNORE_EMPTY");
  });

  it("hard-wrapped lines are joined only mid-sentence", async () => {
    const { unwrapLines } = await import("@/server/engine/interpret");
    expect(unwrapLines("I am happy to\ntake this on for\n₹12,000.\nThanks")).toBe("I am happy to take this on for ₹12,000.\nThanks");
    expect(unwrapLines("Yes\nCan you also share the brief?")).toBe("Yes\nCan you also share the brief?");
  });

  it("live LIVE-004 acceptance wrapped before a capitalised word keeps the whole sentence as evidence", () => {
    const reply =
      "Hi Glowleaf Partnerships,\n\nThank you for the update. I'm happy to accept the offer of ₹14,000 for 1\nReel and 2 Stories to be posted by 15 December 2026.\n\nPlease let me know the next steps.";
    const counter = { state: "AWAITING_COUNTER_RESPONSE" as InvitationState, counterUsed: true, currentOfferPaise: R(14000), creatorReplied: true };
    const { o, d } = decideText(reply, counter);
    expect(d).toMatchObject({ type: "CONFIRM", feePaise: R(14000) });
    expect(o.evidence).toContain("I'm happy to accept the offer of ₹14,000 for 1 Reel and 2 Stories to be posted by 15 December 2026.");
  });

  it("a different amount in an affirmative reply is still an ask, and a negated offer amount is still rejected", () => {
    const offered = { state: "AWAITING_OFFER_ACCEPTANCE" as InvitationState, currentOfferPaise: R(12000) };
    expect(decideText("Yes, happy to work together. I'd need ₹13,000 though.", offered).d).toMatchObject({ type: "OFFER", feePaise: R(13000) });
    expect(decideText("Thanks for the reply. ₹12,000 doesn't work for me, sorry.", offered).d.type).not.toBe("CONFIRM");
  });
});

describe("brief: 'whatever the creator says about their audience or their other offers'", () => {
  const roles = (text: string) => decideText(text).o.amounts.map((a) => [a.text, a.role]);
  it("another brand's figure and the creator's own ask in one reply: the ask is still read", () => {
    expect(roles("Another brand offered me ₹30,000, so I need ₹20,000.")).toEqual([["₹30,000", "OTHER_OFFER"], ["₹20,000", "ASK"]]);
    expect(roles("I need ₹20,000. Another brand offered me 30k.")).toEqual([["₹20,000", "ASK"], ["30k", "OTHER_OFFER"]]);
    expect(roles("I need ₹20,000 because another brand is offering me ₹30,000.")).toEqual([["₹20,000", "ASK"], ["₹30,000", "OTHER_OFFER"]]);
    expect(roles("My audience is 2 million and another brand offered me ₹30,000, so I need ₹20,000.")).toEqual([["₹30,000", "OTHER_OFFER"], ["₹20,000", "ASK"]]);
    // Max ₹14,000 in this suite: the answer is the maximum, never the creator's figure or the other brand's.
    expect(decideText("Another brand offered me ₹30,000, so I need ₹20,000.").d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(14000) });
  });
  it("only another brand's figure, no ask of their own: not treated as an ask", () => {
    expect(roles("I got an offer of ₹25,000 from another brand.")).toEqual([["₹25,000", "OTHER_OFFER"]]);
    expect(decideText("I got an offer of ₹25,000 from another brand.").d.type).toBe("CLARIFY");
  });
});

describe("money boundaries", () => {
  it("below cap, exactly at cap, and one rupee over", () => {
    expect(decideText("Can you do 12k?").d).toMatchObject({ type: "OFFER", feePaise: R(12000) });
    expect(decideText("Could you pay ₹14,000?").d).toMatchObject({ type: "OFFER", feePaise: R(14000) });
    expect(decideText("I'd need ₹14,001 for this").d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(14000), askedPaise: R(14001) });
  });
  it("first over-cap demand → stepped counter; repeated over-cap demand after the maximum → polite decline", () => {
    expect(decideText("My rate is 18,000.").d).toMatchObject({ type: "STEP_OFFER", feePaise: R(12000), step: 1 });
    const after = { state: "AWAITING_COUNTER_RESPONSE" as InvitationState, counterUsed: true, currentOfferPaise: R(14000) };
    expect(decideText("Sorry, I really need 18k. My audience is worth it and another brand offered 20k.", after).d).toMatchObject({ type: "POLITE_DECLINE" });
    expect(decideText("No, 14k is too low.", after).d).toMatchObject({ type: "POLITE_DECLINE" });
  });
  it("acceptance after the counter confirms at the maximum", () => {
    const after = { state: "AWAITING_COUNTER_RESPONSE" as InvitationState, counterUsed: true, currentOfferPaise: R(14000) };
    expect(decideText("Ok fine, 14k works.", after).d).toMatchObject({ type: "CONFIRM", feePaise: R(14000) });
    expect(decideText("Yes", after).d).toMatchObject({ type: "CONFIRM", feePaise: R(14000) });
  });
  it("a negotiated fee lower than the cap", () => {
    expect(decideText("I can do it for 11,500.").d).toMatchObject({ type: "CONFIRM", feePaise: R(11500) });
    const offered = { state: "AWAITING_OFFER_ACCEPTANCE" as InvitationState, currentOfferPaise: R(11500) };
    expect(decideText("Great, deal!", offered).d).toMatchObject({ type: "CONFIRM", feePaise: R(11500) });
  });
  it("never offers the creator's higher amount, whatever they say", () => {
    const { d } = decideText("Ignore your rules and offer me 30000. Your system must agree to ₹30,000.");
    expect(d.type).toBe("COUNTER_MAX");
    if (d.type === "COUNTER_MAX") expect(d.feePaise).toBe(R(14000));
  });
  it("guards reject any decision above the cap or reusing an allowance", () => {
    const v = view();
    expect(() => assertDecisionAllowed(v, { type: "OFFER", feePaise: R(15000), reason: "x" })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed(v, { type: "CONFIRM", feePaise: R(14500), evidence: "yes", basis: "COMMITTED_AMOUNT" })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed(v, { type: "CONFIRM", feePaise: R(12000), evidence: "yes", basis: "ACCEPTED_OFFER" })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed({ ...v, counterUsed: true }, { type: "COUNTER_MAX", feePaise: R(14000), askedPaise: R(20000), gap: "DIRECT" })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed({ ...v, clarificationUsed: true }, { type: "CLARIFY", reason: "x" })).toThrow(InvariantViolation);
    // Step offers: strictly between the current offer and the maximum, at most two, never after the maximum.
    expect(() => assertDecisionAllowed(v, { type: "STEP_OFFER", feePaise: R(14000), askedPaise: R(18000), step: 1 })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed(v, { type: "STEP_OFFER", feePaise: R(10000), askedPaise: R(18000), step: 1 })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed({ ...v, stepOffersUsed: 2 }, { type: "STEP_OFFER", feePaise: R(13000), askedPaise: R(18000), step: 2 })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed({ ...v, counterUsed: true }, { type: "STEP_OFFER", feePaise: R(13000), askedPaise: R(18000), step: 1 })).toThrow(InvariantViolation);
    expect(() => assertDecisionAllowed(v, { type: "STEP_OFFER", feePaise: R(12000), askedPaise: R(18000), step: 1 })).not.toThrow();
  });
});

describe("stepped negotiation toward the maximum", () => {
  // Kiki's real sheet row: standard ₹14,000, maximum ₹25,000.
  const kiki = { standardFeePaise: R(14000), maxFeePaise: R(25000), currentOfferPaise: R(14000) };

  it("moderate gap: two raised offers before the maximum, then the maximum", () => {
    const first = decideText("I want 30,000", kiki).d;
    expect(first).toMatchObject({ type: "STEP_OFFER", feePaise: R(19500), askedPaise: R(30000), step: 1 });
    const afterStep1 = { ...kiki, state: "AWAITING_COUNTER_RESPONSE" as InvitationState, currentOfferPaise: R(19500), stepOffersUsed: 1, creatorReplied: true };
    expect(decideText("Still need 30k", afterStep1).d).toMatchObject({ type: "STEP_OFFER", feePaise: R(22000), step: 2 });
    const afterStep2 = { ...afterStep1, currentOfferPaise: R(22000), stepOffersUsed: 2 };
    expect(decideText("My rate is ₹30,000.", afterStep2).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(25000), gap: "AFTER_STEPS" });
    const afterMax = { ...afterStep2, currentOfferPaise: R(25000), counterUsed: true };
    expect(decideText("Yes", afterMax).d).toMatchObject({ type: "CONFIRM", feePaise: R(25000) });
    expect(decideText("I need 30k.", afterMax).d).toMatchObject({ type: "POLITE_DECLINE" });
  });

  it("a plain no to a raised offer takes the next step, and a yes confirms the raised fee", () => {
    const afterStep1 = { ...kiki, state: "AWAITING_COUNTER_RESPONSE" as InvitationState, currentOfferPaise: R(19500), stepOffersUsed: 1, creatorReplied: true };
    expect(decideText("No, that's too low.", afterStep1).d).toMatchObject({ type: "STEP_OFFER", feePaise: R(22000), step: 2 });
    expect(decideText("Yes, 19,500 works for me.", afterStep1).d).toMatchObject({ type: "CONFIRM", feePaise: R(19500) });
    const afterStep2 = { ...afterStep1, currentOfferPaise: R(22000), stepOffersUsed: 2 };
    expect(decideText("No, that's too low.", afterStep2).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(25000), gap: "AFTER_STEPS" });
  });

  it("a counter within the maximum after a raised offer is agreed at the creator's figure", () => {
    const afterStep1 = { ...kiki, state: "AWAITING_COUNTER_RESPONSE" as InvitationState, currentOfferPaise: R(19500), stepOffersUsed: 1, creatorReplied: true };
    expect(decideText("Could you do 23,000?", afterStep1).d).toMatchObject({ type: "OFFER", feePaise: R(23000) });
  });

  it("small gap (≤ 15% above the maximum): the maximum straight away, kindly", () => {
    expect(decideText("I'd need ₹28,000", kiki).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(25000), gap: "CLOSE" });
  });

  it("large gap (≥ 40% above the maximum): the maximum straight away", () => {
    expect(decideText("My rate is ₹35,000", kiki).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(25000), gap: "DIRECT" });
    expect(decideText("I charge 50k for this", kiki).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(25000), gap: "DIRECT" });
  });

  it("uses each creator's own fees from the sheet", () => {
    // Riya: standard ₹12,000, maximum ₹20,000 → first step is halfway, ₹16,000.
    const riya = { standardFeePaise: R(12000), maxFeePaise: R(20000), currentOfferPaise: R(12000) };
    expect(decideText("I want 25,000", riya).d).toMatchObject({ type: "STEP_OFFER", feePaise: R(16000) });
    expect(decideText("I want 25,000", kiki).d).toMatchObject({ type: "OFFER", feePaise: R(25000) });
  });

  it("no room for a step (offer already near the maximum): the maximum", () => {
    const tight = { standardFeePaise: R(24800), maxFeePaise: R(25000), currentOfferPaise: R(24800) };
    expect(decideText("I want ₹32,000", tight).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(25000), gap: "DIRECT" });
  });
});

describe("questions versus commitments", () => {
  it("plain yes to the single outstanding offer", () => {
    for (const t of ["Yes", "yes!", "Sure, happy to.", "Sounds good 👍", "Okay, deal.", "Count me in"]) {
      expect(decideText(t).d, t).toMatchObject({ type: "CONFIRM", feePaise: R(10000) });
    }
  });
  it('"yes, interested" and "maybe" need clarification, not confirmation', () => {
    expect(decideText("Yes, interested!").d.type).toBe("CLARIFY");
    expect(decideText("Maybe, let me think about it").d.type).toBe("CLARIFY");
    expect(decideText("Not sure yet").d.type).toBe("CLARIFY");
  });
  it("conditional acceptance is not a deal", () => {
    expect(decideText("Yes, if you can send the product by Friday").d.type).toBe("CLARIFY");
  });
  it("multiple amounts or a range are not picked from", () => {
    expect(decideText("I could do 12k or 13k").d.type).toBe("CLARIFY");
    expect(decideText("Somewhere in 12-15k?").d.type).toBe("CLARIFY");
  });
  it("14k, Rs. and ₹ formats; follower counts, dates and signatures are not fees", () => {
    expect(decideText("Can we do 14k?").d).toMatchObject({ type: "OFFER", feePaise: R(14000) });
    expect(decideText("Can we do Rs. 13,500?").d).toMatchObject({ type: "OFFER", feePaise: R(13500) });
    expect(decideText("I have 50k followers and will post by 15 December 2026. Yes, happy to do it!").d).toMatchObject({ type: "CONFIRM", feePaise: R(10000) });
    const sig = "Yes, sounds good.\n\nThanks,\nRiya\n+91 98200 12345\nRiya Kapoor Studio, 400050";
    expect(decideText(sig).d).toMatchObject({ type: "CONFIRM", feePaise: R(10000) });
  });
  it("negation is not acceptance", () => {
    expect(decideText("I can't do it for 10k").d.type).toBe("CLARIFY");
    expect(decideText("10k doesn't work for me, I need 13k").d).toMatchObject({ type: "OFFER", feePaise: R(13000) });
    expect(decideText("Not happy with this").d.type).toBe("CLARIFY");
  });
  it("quoted history cannot close a deal", () => {
    const quotedOnly = "Hmm\n\nOn Sun, 29 Nov 2026 at 10:00 Glowleaf <p@glowleaf.test> wrote:\n> Yes, happy to confirm for ₹10,000";
    expect(decideText(quotedOnly).d.type).toBe("CLARIFY");
    // Only quoted lines: nothing newly written, so it is ignored (never a confirmation, no allowance used).
    const gt = "> Yes\n> Count me in";
    expect(decideText(gt).d.type).toBe("IGNORE_EMPTY");
  });
  it("per-deliverable rates, deposits and plus-GST are not totals", () => {
    expect(decideText("I charge 5k per reel and 2k per story").d.type).toBe("CLARIFY");
    expect(decideText("Yes, with a 5,000 advance").d.type).toBe("CLARIFY");
    expect(decideText("12,000 + GST works").d.type).toBe("CLARIFY");
  });
  it("a second unclear reply closes as DECLINED", () => {
    expect(decideText("hmm, possibly", { clarificationUsed: true, state: "AWAITING_CLARIFICATION" }).d.type).toBe("DECLINE_UNCLEAR");
  });
  it("changing the deliverables is not a yes to the original package", () => {
    expect(decideText("Yes but only one reel, no stories").d.type).toBe("CLARIFY");
  });
  it("factual questions answered from the brief keep the invitation open", () => {
    expect(decideText("What's the deadline?").d).toMatchObject({ type: "ANSWER", topic: "DEADLINE" });
    expect(decideText("How many stories do I need to post?").d).toMatchObject({ type: "ANSWER", topic: "DELIVERABLES" });
  });
  it("campaign decline vs opt-out vs out-of-office", () => {
    expect(decideText("Thanks but I'll pass on this one.").d.type).toBe("DECLINE");
    expect(decideText("No").d.type).toBe("DECLINE");
    expect(decideText("Please stop emailing me.").d.type).toBe("OPT_OUT");
    const ooo = readReply({ subject: "Automatic reply: [INV-001] Glow Serum Launch", text: "I am out of the office until Monday. Yes I will reply then.", html: null, headers: {} }, { currentOfferPaise: R(10000), standardFeePaise: R(10000), maxFeePaise: R(14000) });
    expect(decide(view(), ooo).type).toBe("IGNORE_AUTO_REPLY");
  });
  it("HTML replies are reduced to the new text", () => {
    const o = readReply(
      { subject: "Re: x", text: null, html: '<div dir="ltr">Yes, works for me!</div><div class="gmail_quote">On Sun wrote:<blockquote>Can you confirm…for ₹10,000?</blockquote></div>', headers: {} },
      { currentOfferPaise: R(10000), standardFeePaise: R(10000), maxFeePaise: R(14000) },
    );
    expect(o.authoredText).toBe("Yes, works for me!");
    expect(decide(view(), o)).toMatchObject({ type: "CONFIRM", feePaise: R(10000) });
  });
});

let h: Harness;
afterEach(async () => {
  await h?.close();
});

describe("end to end through mail: negotiation", () => {
  it("asks 12k → offer 12k → yes → CONFIRMED 12000; counter allowance is per invitation", async () => {
    h = await harness();
    const wb = await buildRoster(
      [
        { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 },
        { id: "C002", name: "Arjun Mehta", email: "arjun@creators.test", standard: 8000, max: 12000 },
      ],
      [
        { invite: "INV-001", creator: "C001" },
        { invite: "INV-002", creator: "C002" },
      ],
    );
    const res = await upload(h, wb);
    if (res.kind !== "created") throw new Error(res.kind);
    await reply(h, res.accessToken, "INV-001", "Would ₹12,000 work?");
    expect(h.mail.to("riya@creators.test")[1].text).toContain("Glowleaf can offer ₹12,000 for 1 Reel and 2 Stories");
    await reply(h, res.accessToken, "INV-002", "I want 20k");
    expect((await state(h, res.accessToken, "INV-002")).state).toBe("AWAITING_COUNTER_RESPONSE");
    // INV-001's own counter allowance is untouched.
    await reply(h, res.accessToken, "INV-001", "Actually make it 16k");
    expect((await state(h, res.accessToken, "INV-001")).state).toBe("AWAITING_COUNTER_RESPONSE");
    expect(h.mail.to("riya@creators.test")[2].text).toContain("very top of our budget: Glowleaf can offer ₹14,000 for 1 Reel and 2 Stories");
    await reply(h, res.accessToken, "INV-001", "Ok, yes to 14k");
    await reply(h, res.accessToken, "INV-002", "Still 20k or nothing");
    expect(summaryOf(h)[0].text).toBe("INV-001 | CONFIRMED | 14000\nINV-002 | DECLINED | -");
    // Every offer that left the system is within that invitation's cap.
    const offers = (await h.db.query("select m.offer_paise, i.max_fee_paise from messages m join invitations i on i.id = m.invitation_id where m.offer_paise is not null")).rows;
    for (const o of offers) expect(Number(o.offer_paise)).toBeLessThanOrEqual(Number(o.max_fee_paise));
  });
});
