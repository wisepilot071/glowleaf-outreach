import type { Paise } from "../money";
import type { Brief, Decision, NegotiationView, Observation, RightsTopic } from "./types";
import { isTerminal } from "./types";

/**
 * Glowleaf's business rules. Pure and deterministic: given the invitation's
 * stored negotiation state and a structured reading of the reply, return what
 * to do. Nothing here sends mail or writes state.
 */

export function isRightsCovered(brief: Brief, topic: RightsTopic): boolean {
  if (topic === "EXCLUSIVITY") return Boolean(brief.exclusivityTerms) || /\bexclusiv/i.test(brief.brief ?? "");
  return Boolean(brief.usageTerms) || /\b(?:paid ads?|ad usage|usage rights|whitelist|re-?use|repurpose)\b/i.test(brief.brief ?? "");
}

export function decide(v: NegotiationView, o: Observation): Decision {
  if (isTerminal(v.state)) throw new Error("decide() called for a closed invitation");

  if (o.optOut) return { type: "OPT_OUT" };
  if (o.autoReply) return { type: "IGNORE_AUTO_REPLY" };
  // Nothing newly written (e.g. only quoted history): not a response, and it must not use up the clarification.
  if (!o.authoredText.trim()) return { type: "IGNORE_EMPTY" };

  const asks = uniq(o.amounts.filter((a) => a.role === "ASK").map((a) => a.paise));
  const offer = v.currentOfferPaise;

  const uncovered = uniq(o.rights.map((r) => r.topic)).filter((t) => !isRightsCovered(v.brief, t));
  if (uncovered.length) {
    const quote = o.rights.filter((r) => uncovered.includes(r.topic)).map((r) => r.quote).join(" ");
    const askWithinRange = asks.length === 1 ? asks[0] : null;
    return { type: "ESCALATE", topics: uncovered, quote, feeUnderDiscussionPaise: askWithinRange ?? offer };
  }
  const covered = uniq(o.rights.map((r) => r.topic));
  if (covered.length) return { type: "ANSWER_TERMS", topics: covered };

  const unclear = (reason: string): Decision =>
    v.clarificationUsed ? { type: "DECLINE_UNCLEAR", reason: `still unclear after clarification: ${reason}` } : { type: "CLARIFY", reason };

  if (o.decline && asks.length === 0 && !o.negatesOffer && !o.conditional && !o.affirmative) {
    return { type: "DECLINE", reason: "creator declined this campaign" };
  }

  const tricky = o.amounts.filter((a) => ["PER_UNIT", "DEPOSIT", "TAX_EXTRA", "RANGE"].includes(a.role));
  if (tricky.length) return unclear(`the amount is not a single total fee (${tricky.map((t) => t.text).join(", ")})`);
  // Several fees that are all above the maximum leave nothing to clarify: none of them can be met,
  // so answer the lowest one (the maximum counter, or a polite decline once the maximum was offered).
  if (asks.length > 1 && asks.every((a) => a > v.maxFeePaise)) {
    const lowest = Math.min(...asks);
    if (!v.counterUsed) return negotiateTowardMax(v, lowest);
    return { type: "POLITE_DECLINE", askedPaise: lowest, reason: "asked above the approved maximum after the maximum offer" };
  }
  if (asks.length > 1) return unclear(`the reply mentions more than one fee (${o.amounts.filter((a) => a.role === "ASK").map((a) => a.text).join(", ")})`);
  if (o.decline) return unclear("the reply mixes refusal with other conditions");
  if (o.scopeChange) return unclear("the reply changes the deliverables or deadline");
  if (o.conditional) return unclear("the acceptance depends on a condition");
  if (o.hedged && !o.commitment) return unclear("the reply is non-committal");

  const ask: Paise | null = asks[0] ?? null;
  const askInQuestion = ask != null && o.amounts.some((a) => a.role === "ASK" && a.paise === ask && a.inQuestion);

  // A clear yes to the one current offer.
  const refsMatch = o.amounts.filter((a) => a.role === "OFFER_REF").every((a) => a.paise === offer);
  if (offer != null && ask == null && o.affirmative && !o.interestOnly && !o.negatesOffer && refsMatch && o.evidence) {
    return { type: "CONFIRM", feePaise: offer, evidence: o.evidence, basis: "ACCEPTED_OFFER" };
  }

  if (ask != null) {
    // An explicit commitment to deliver for an exact fee within the approved maximum.
    if (o.commitment && !askInQuestion && ask <= v.maxFeePaise && o.evidence) {
      return { type: "CONFIRM", feePaise: ask, evidence: o.evidence, basis: "COMMITTED_AMOUNT" };
    }
    if (ask <= v.maxFeePaise) return { type: "OFFER", feePaise: ask, reason: "creator asked for a fee within the approved maximum" };
    if (!v.counterUsed) return negotiateTowardMax(v, ask);
    return { type: "POLITE_DECLINE", askedPaise: ask, reason: "asked above the approved maximum after the maximum offer" };
  }

  if (o.factualQuestion && !o.unansweredQuestion) return { type: "ANSWER", topic: o.factualQuestion };
  if (o.negatesOffer) {
    if (v.state === "AWAITING_COUNTER_RESPONSE") {
      // Turned down a step offer without naming a fee: take the next step up (or the maximum).
      if (!v.counterUsed) return negotiateTowardMax(v, null);
      return { type: "POLITE_DECLINE", askedPaise: v.maxFeePaise, reason: "did not accept the maximum offer" };
    }
    return unclear("the creator did not accept the fee but named no amount");
  }
  if (o.interestOnly) return unclear("the creator is interested but did not accept the fee");
  if (o.unansweredQuestion) return unclear("the creator asked something the brief does not answer");
  return unclear("the reply does not clearly accept or decline");
}

/** Ask at most this share above the maximum: the gap is small, so offer the maximum at once, warmly. */
export const CLOSE_GAP = 0.15;
/** Ask at least this share above the maximum: steps cannot bridge it, so offer the maximum at once. */
export const WIDE_GAP = 0.4;
/** Intermediate counter-offers made before the one maximum offer when the gap is in between. */
export const MAX_STEP_OFFERS = 2;
/** Step offers are rounded down to whole ₹500. */
const STEP_ROUNDING_PAISE = 50_000;

/**
 * The creator wants more than the approved maximum (or turned down a step offer).
 * Close gap → the maximum now, kindly. Wide gap → the maximum now, as the full budget.
 * In between → up to two step offers, each halfway from the current offer to the maximum,
 * and only then the maximum. Every step is strictly between the current offer and the maximum.
 */
export function negotiateTowardMax(v: NegotiationView, askedPaise: Paise | null): Decision {
  const max = v.maxFeePaise;
  if (askedPaise != null && askedPaise <= Math.round(max * (1 + CLOSE_GAP))) {
    return { type: "COUNTER_MAX", feePaise: max, askedPaise, gap: "CLOSE" };
  }
  if (askedPaise != null && askedPaise >= Math.round(max * (1 + WIDE_GAP))) {
    return { type: "COUNTER_MAX", feePaise: max, askedPaise, gap: "DIRECT" };
  }
  const step = v.stepOffersUsed < MAX_STEP_OFFERS ? nextStepOffer(v.currentOfferPaise ?? v.standardFeePaise, max) : null;
  if (step == null) {
    return { type: "COUNTER_MAX", feePaise: max, askedPaise, gap: v.stepOffersUsed > 0 ? "AFTER_STEPS" : "DIRECT" };
  }
  return { type: "STEP_OFFER", feePaise: step, askedPaise, step: (v.stepOffersUsed + 1) as 1 | 2 };
}

/** Halfway from the current offer to the maximum, rounded down to ₹500; null when there is no room for a step. */
export function nextStepOffer(currentPaise: Paise, maxPaise: Paise): Paise | null {
  const raw = currentPaise + (maxPaise - currentPaise) / 2;
  const rounded = Math.floor(raw / STEP_ROUNDING_PAISE) * STEP_ROUNDING_PAISE;
  return rounded > currentPaise && rounded < maxPaise ? rounded : null;
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

export class InvariantViolation extends Error {}

/**
 * Last line of defence, applied where state and messages are committed,
 * whatever produced the decision.
 */
export function assertDecisionAllowed(v: NegotiationView, d: Decision): void {
  const cap = v.maxFeePaise;
  switch (d.type) {
    case "CONFIRM":
      if (!(d.feePaise > 0 && d.feePaise <= cap)) throw new InvariantViolation(`confirmed fee ${d.feePaise} exceeds maximum ${cap}`);
      if (!d.evidence || !d.evidence.trim()) throw new InvariantViolation("confirmation without creator evidence");
      if (d.basis === "ACCEPTED_OFFER" && d.feePaise !== v.currentOfferPaise) throw new InvariantViolation("accepted fee differs from the current offer");
      break;
    case "OFFER":
      if (!(d.feePaise > 0 && d.feePaise <= cap)) throw new InvariantViolation(`offer ${d.feePaise} exceeds maximum ${cap}`);
      break;
    case "STEP_OFFER": {
      if (v.counterUsed) throw new InvariantViolation("step offer after the maximum offer");
      if (v.stepOffersUsed >= MAX_STEP_OFFERS) throw new InvariantViolation("step offers already used");
      const floor = v.currentOfferPaise ?? v.standardFeePaise;
      if (!(d.feePaise > floor && d.feePaise < cap)) throw new InvariantViolation(`step offer ${d.feePaise} must be above ${floor} and below the maximum ${cap}`);
      break;
    }
    case "COUNTER_MAX":
      if (v.counterUsed) throw new InvariantViolation("maximum counter already used");
      if (d.feePaise !== cap) throw new InvariantViolation("counter must be exactly the approved maximum");
      break;
    case "CLARIFY":
      if (v.clarificationUsed) throw new InvariantViolation("clarification already used");
      break;
    default:
      break;
  }
}
