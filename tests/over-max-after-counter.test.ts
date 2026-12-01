import { describe, expect, it } from "vitest";
import { assertDecisionAllowed, decide } from "@/server/engine/decide";
import { readReply } from "@/server/engine/interpret";
import type { InvitationState, NegotiationView } from "@/server/engine/types";

const R = (rupees: number) => rupees * 100;

// Live test 2026-12-01: standard ₹12,000, max ₹20,000. Creator asked ₹40,000, got the ₹20,000 maximum,
// then thanked Glowleaf "for offering ₹20,000" and insisted on ₹30,000. The ₹20,000 was misread as a
// second ask, so the app asked for clarification instead of closing the negotiation.
function afterMax(over: Partial<NegotiationView> = {}): NegotiationView {
  return {
    state: "AWAITING_COUNTER_RESPONSE" as InvitationState,
    standardFeePaise: R(12000),
    maxFeePaise: R(20000),
    currentOfferPaise: R(20000),
    counterUsed: true,
    stepOffersUsed: 0,
    clarificationUsed: false,
    creatorReplied: true,
    brief: {
      inviteId: "INV-001", creatorName: "sagar", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories",
      postDeadline: "2026-12-15", product: null, brief: null, exclusivityTerms: null, usageTerms: null,
    },
    ...over,
  };
}

function run(text: string, v = afterMax()) {
  const o = readReply({ subject: "Re: [INV-001] Glow Serum Launch", text, html: null, headers: {} }, { currentOfferPaise: v.currentOfferPaise, standardFeePaise: v.standardFeePaise, maxFeePaise: v.maxFeePaise });
  const d = decide(v, o);
  assertDecisionAllowed(v, d);
  return { o, d };
}

const LIVE_REPLY =
  "Hi Glowleaf Partnerships,\r\n\r\nThank you for following up and for offering ₹20,000.\r\n\r\nWhile I would love to work with you on the Glow Serum Launch, the lowest\r\nrate I can accept for 1 Reel and 2 Stories is ₹30,000.\r\n\r\nPlease let me know if you are able to adjust the budget to ₹30,000 so we\r\ncan move forward with the collaboration.\r\n\r\nBest regards,\r\nSagar Choudhary";

describe("still above the maximum after the maximum offer", () => {
  it("reads 'thank you for offering ₹20,000' as Glowleaf's offer, not a second ask", () => {
    const { o } = run(LIVE_REPLY);
    expect(o.amounts.find((a) => a.paise === R(20000))?.role).toBe("OFFER_REF");
  });

  it("the live reply closes with a polite decline instead of a clarification", () => {
    expect(run(LIVE_REPLY).d).toMatchObject({ type: "POLITE_DECLINE", askedPaise: R(30000) });
  });

  it.each([
    "Thanks for the ₹20,000 you offered, but I need ₹30,000.",
    "You're offering ₹20,000 but my minimum is ₹30,000.",
    "Your offer of ₹20,000 is noted; I can only do ₹30,000.",
  ])("other phrasings of the same insistence decline: %s", (text) => {
    expect(run(text).d.type).toBe("POLITE_DECLINE");
  });

  it("two different fees both above the maximum after the max offer still decline (no clarification needed)", () => {
    expect(run("I could do ₹30,000, ideally ₹35,000.").d).toMatchObject({ type: "POLITE_DECLINE", askedPaise: R(30000) });
  });

  it("two fees where one is within the maximum are still unclear", () => {
    expect(run("Could you do ₹18,000 or ₹30,000?").d.type).toBe("CLARIFY");
  });

  it("before the maximum offer, several asks all above it take the maximum-counter path at the lowest ask", () => {
    const v = afterMax({ state: "AWAITING_FIRST_REPLY", currentOfferPaise: R(12000), counterUsed: false, creatorReplied: false });
    expect(run("My rate is ₹40,000, at a push ₹35,000.", v).d).toMatchObject({ type: "COUNTER_MAX", feePaise: R(20000), askedPaise: R(35000) });
  });
});
