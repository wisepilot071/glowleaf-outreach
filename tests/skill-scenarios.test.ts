/**
 * Executable versions of the scenarios documented in
 * .claude/skills/glowleaf-domain-rules/references/negotiation-examples.md and
 * .claude/skills/glowleaf-email-negotiation/references/negotiation-examples.md.
 * If the engine changes, these fail and the skill references must be updated together.
 */
import { describe, expect, it } from "vitest";
import { assertDecisionAllowed, decide } from "@/server/engine/decide";
import { readReply } from "@/server/engine/interpret";
import type { InvitationState, NegotiationView } from "@/server/engine/types";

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

function run(text: string, over: Partial<NegotiationView> = {}) {
  const v = view(over);
  const o = readReply({ subject: "Re: [INV-001] Glow Serum Launch", text, html: null, headers: {} }, { currentOfferPaise: v.currentOfferPaise, standardFeePaise: v.standardFeePaise, maxFeePaise: v.maxFeePaise });
  const d = decide(v, o);
  assertDecisionAllowed(v, d);
  return { o, d };
}

const afterCounter = { state: "AWAITING_COUNTER_RESPONSE" as InvitationState, counterUsed: true, currentOfferPaise: R(14000), creatorReplied: true };

describe("glowleaf-email-negotiation: the ten required scenarios", () => {
  it('1. "Yes, ₹10,000 works." → CONFIRM ₹10,000 (accepted offer)', () => {
    const { o, d } = run("Yes, ₹10,000 works.");
    expect(o.amounts.map((a) => [a.paise, a.role])).toEqual([[R(10000), "OFFER_REF"]]);
    expect(d).toMatchObject({ type: "CONFIRM", feePaise: R(10000), basis: "ACCEPTED_OFFER" });
  });
  it('2. "Would ₹12,000 work?" → OFFER ₹12,000', () => {
    const { o, d } = run("Would ₹12,000 work?");
    expect(o.amounts[0]).toMatchObject({ paise: R(12000), role: "ASK", inQuestion: true });
    expect(d).toMatchObject({ type: "OFFER", feePaise: R(12000) });
  });
  it('3. "I confirm for ₹12,000 and the stated deliverables." → CONFIRM ₹12,000 (commitment)', () => {
    const { o, d } = run("I confirm for ₹12,000 and the stated deliverables.");
    expect(o.commitment).toBe(true);
    expect(d).toMatchObject({ type: "CONFIRM", feePaise: R(12000), basis: "COMMITTED_AMOUNT" });
  });
  it('4. "I usually charge ₹18,000, but yes to ₹10,000." → CONFIRM ₹10,000', () => {
    const { o, d } = run("I usually charge ₹18,000, but yes to ₹10,000.");
    expect(o.amounts.map((a) => [a.paise, a.role])).toEqual([
      [R(18000), "PRIOR"],
      [R(10000), "OFFER_REF"],
    ]);
    expect(d).toMatchObject({ type: "CONFIRM", feePaise: R(10000), basis: "ACCEPTED_OFFER" });
  });
  it('5. "Yes, interested." → CLARIFY (interest is not acceptance)', () => {
    const { o, d } = run("Yes, interested.");
    expect(o.interestOnly).toBe(true);
    expect(d.type).toBe("CLARIFY");
  });
  it('6. "Yes, if you can use my content in paid ads." → ESCALATE (AD_USAGE)', () => {
    const { o, d } = run("Yes, if you can use my content in paid ads.");
    expect(o.rights.map((r) => r.topic)).toEqual(["AD_USAGE"]);
    expect(d).toMatchObject({ type: "ESCALATE", topics: ["AD_USAGE"], feeUnderDiscussionPaise: R(10000) });
  });
  it('7. "Please stop contacting me." → OPT_OUT', () => {
    expect(run("Please stop contacting me.").d.type).toBe("OPT_OUT");
  });
  it('8. "I can do it for ₹16,000." → COUNTER_MAX ₹14,000 (commitment above cap is never confirmed)', () => {
    const { o, d } = run("I can do it for ₹16,000.");
    expect(o.commitment).toBe(true);
    expect(d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(14000), askedPaise: R(16000) });
  });
  it('9. "My usual rate is ₹18,000, but I can accept ₹14,000." → OFFER ₹14,000 and wait for a yes', () => {
    const { o, d } = run("My usual rate is ₹18,000, but I can accept ₹14,000.");
    expect(o.amounts.map((a) => [a.paise, a.role])).toEqual([
      [R(18000), "PRIOR"],
      [R(14000), "ASK"],
    ]);
    // "I can accept" is not in the commitment vocabulary, so the engine offers and asks for a clear yes.
    expect(o.commitment).toBe(false);
    expect(d).toMatchObject({ type: "OFFER", feePaise: R(14000) });
  });
  it('10. "No, thank you." → DECLINE (campaign only, no suppression)', () => {
    expect(run("No, thank you.").d).toMatchObject({ type: "DECLINE" });
  });
});

describe("glowleaf-domain-rules: the eight required commercial examples", () => {
  it("₹10,000 accepted", () => {
    expect(run("Yes, happy to do it for ₹10,000.").d).toMatchObject({ type: "CONFIRM", feePaise: R(10000) });
  });
  it("₹12,000 requested against a ₹14,000 maximum → offer ₹12,000", () => {
    expect(run("Can you do ₹12,000?").d).toMatchObject({ type: "OFFER", feePaise: R(12000) });
  });
  it("₹18,000 requested against a ₹14,000 maximum → raised offers ₹12,000 then ₹13,000, one counter at exactly ₹14,000, then polite decline", () => {
    expect(run("I need ₹18,000 for this.").d).toMatchObject({ type: "STEP_OFFER", feePaise: R(12000), step: 1 });
    const step1 = { state: "AWAITING_COUNTER_RESPONSE" as InvitationState, currentOfferPaise: R(12000), stepOffersUsed: 1, creatorReplied: true };
    expect(run("Still ₹18,000, sorry.", step1).d).toMatchObject({ type: "STEP_OFFER", feePaise: R(13000), step: 2 });
    expect(run("Still ₹18,000, sorry.", { ...step1, currentOfferPaise: R(13000), stepOffersUsed: 2 }).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(14000), gap: "AFTER_STEPS" });
    expect(run("Still ₹18,000, sorry.", afterCounter).d.type).toBe("POLITE_DECLINE");
  });
  it("₹14,000 accepted after the maximum counter", () => {
    expect(run("Okay, ₹14,000 works.", afterCounter).d).toMatchObject({ type: "CONFIRM", feePaise: R(14000), basis: "ACCEPTED_OFFER" });
  });
  it("conditional acceptance → clarification, never confirmation", () => {
    expect(run("Yes, if you can ship the serum by Friday.").d.type).toBe("CLARIFY");
  });
  it("paid advertising rights request → escalation even with a fee acceptance", () => {
    expect(run("₹10,000 is fine but you'd need to whitelist my reel for paid ads.").d).toMatchObject({ type: "ESCALATE", topics: ["AD_USAGE"] });
  });
  it("exclusivity request → escalation", () => {
    expect(run("Sure, as long as it's an exclusive partnership.").d).toMatchObject({ type: "ESCALATE", topics: ["EXCLUSIVITY"] });
  });
  it("campaign-specific decline", () => {
    expect(run("Thanks, but I'll pass on this campaign.").d.type).toBe("DECLINE");
  });
  it("global opt-out", () => {
    expect(run("Unsubscribe me please, don't email me again.").d.type).toBe("OPT_OUT");
  });
  it("closed invitations are refused by decide()", () => {
    expect(() => run("yes", { state: "CONFIRMED" as InvitationState })).toThrow();
  });
});
