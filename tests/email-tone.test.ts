import { describe, expect, it } from "vitest";
import { renderAgreement, renderClarify, renderCounterMax, renderOffer, renderStepOffer, renderOpening, renderPoliteDecline, renderReminder } from "@/server/engine/render";
import type { Brief } from "@/server/engine/types";

const R = (rupees: number) => rupees * 100;
const brief = (over: Partial<Brief> = {}): Brief => ({
  inviteId: "INV-001",
  creatorName: "Riya Kapoor",
  niche: "Skincare",
  campaign: "Glow Serum Launch",
  deliverables: "1 Reel and 2 Stories",
  postDeadline: "2026-12-15",
  product: null,
  brief: null,
  exclusivityTerms: null,
  usageTerms: null,
  ...over,
});

describe("persuasive, honest creator emails", () => {
  it("opening keeps the case wording, personalises from the roster niche, makes yes easy, never shows the maximum", () => {
    const { subject, body } = renderOpening(brief(), R(10000));
    expect(subject).toBe("[INV-001] Glow Serum Launch");
    expect(body).toContain("Glowleaf would love to work with you on Glow Serum Launch. The fee is ₹10,000 for 1 Reel and 2 Stories, to be posted by 15 December 2026.");
    expect(body).toContain("Your skincare content is a natural fit for this campaign");
    expect(body).toContain("Can you confirm that you're happy to take this on for ₹10,000?");
    expect(body).toContain('A quick "yes" is all we need');
    expect(body).not.toMatch(/14,000|maximum|budget/i);
  });

  it("without a niche, no personalisation is invented", () => {
    expect(renderOpening(brief({ niche: null }), R(10000)).body).not.toContain("natural fit");
  });

  it("the max counter acknowledges the creator's own rate and tailors to the gap", () => {
    const far = renderCounterMax(brief(), R(14000), undefined, R(20000)).body;
    expect(far).toContain("Thank you for sharing your rate of ₹20,000.");
    expect(far).toContain("We understand and respect the value you bring");
    expect(far).toContain("The most Glowleaf can offer for this campaign is ₹14,000 for 1 Reel and 2 Stories");
    expect(far).toContain("full budget approved for this collaboration, so it is our best offer");
    expect(far).toContain("Can you confirm that you're happy to take this on for ₹14,000?");

    const close = renderCounterMax(brief(), R(14000), undefined, R(15000)).body;
    expect(close).toContain("We're really close");
    expect(close).toContain("very top of our budget");
    expect(close).not.toContain("respect the value");

    const after = renderCounterMax(brief(), R(14000), undefined, R(17000), "AFTER_STEPS").body;
    expect(after).toContain("We've stretched as far as we possibly can");
    expect(after).toContain("full budget approved");
  });

  it("step offers raise the fee kindly and never call it the final budget", () => {
    const s1 = renderStepOffer(brief(), R(12000), 1, undefined, R(17000)).body;
    expect(s1).toContain("Thank you for sharing your rate of ₹17,000");
    expect(s1).toContain("meet you part of the way");
    expect(s1).toContain("₹12,000 for 1 Reel and 2 Stories");
    expect(s1).toContain("Can you confirm that you're happy to take this on for ₹12,000?");
    expect(s1).not.toMatch(/full budget|best offer|most Glowleaf can offer/);
    const s2 = renderStepOffer(brief(), R(13000), 2, undefined, null).body;
    expect(s2).toContain("stretch further");
    expect(s2).not.toMatch(/full budget|best offer|₹14,000/);
  });

  it("no email invents urgency, scarcity, other creators or product claims", () => {
    const all = [
      renderOpening(brief(), R(10000)).body,
      renderReminder(brief(), R(10000)).body,
      renderOffer(brief(), R(12000)).body,
      renderCounterMax(brief(), R(14000), undefined, R(20000)).body,
      renderStepOffer(brief(), R(12000), 1, undefined, R(17000)).body,
      renderClarify(brief(), R(10000), "the reply is non-committal").body,
      renderAgreement(brief(), R(12000)).body,
      renderPoliteDecline(brief(), R(14000)).body,
    ].join("\n");
    expect(all).not.toMatch(/only \d+ (spots|slots)|limited time|expires|hurry|other creators|most creators|ingredient|today only/i);
    // Every creator email keeps the opt-out line.
    expect(all.match(/reply "stop" and we won't email you again/g)).toHaveLength(8);
  });

  it("offer, reminder, clarification, agreement and decline stay warm and end with one clear step", () => {
    expect(renderOffer(brief(), R(12000)).body).toContain("Good news: Glowleaf can offer ₹12,000 for 1 Reel and 2 Stories");
    expect(renderReminder(brief(), R(10000)).body).toContain("Just following up on Glowleaf's invitation for Glow Serum Launch");
    expect(renderClarify(brief(), R(10000), "x").body).toContain('for ₹10,000 in total? A quick "yes" or "no" is perfect.');
    expect(renderAgreement(brief(), R(12000)).body).toContain("Wonderful, thank you, that's confirmed: ₹12,000");
    expect(renderPoliteDecline(brief(), R(14000)).body).toContain("would be glad to work with you on a future Glowleaf campaign");
  });
});
