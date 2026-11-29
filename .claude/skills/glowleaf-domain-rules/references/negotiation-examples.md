# Commercial worked examples

Invitation used throughout: `INV-001`, Riya Kapoor, Glow Serum Launch, 1 Reel and 2 Stories by 15 December 2026, standard ₹10,000, maximum ₹14,000. Every example below is asserted in `tests/skill-scenarios.test.ts` ("glowleaf-domain-rules" block) or the slice tests named.

## 1. ₹10,000 accepted

- State: AWAITING_FIRST_REPLY, current offer ₹10,000.
- Reply: "Yes, happy to do it for ₹10,000."
- Reading: affirmative + commitment; ₹10,000 equals the current offer.
- Decision: CONFIRM ₹10,000. Agreement email "Thank you, that's confirmed: ₹10,000 for 1 Reel and 2 Stories, to be posted by 15 December 2026."
- Result: CONFIRMED; summary line `INV-001 | CONFIRMED | 10000` (`tests/slice1-first-deal.test.ts`).

## 2. ₹12,000 requested against a ₹14,000 maximum

- Reply: "Can you do ₹12,000?"
- Reading: one ASK ₹12,000, in a question, no commitment.
- Decision: OFFER ₹12,000 → "Glowleaf can offer ₹12,000 for 1 Reel and 2 Stories, to be posted by 15 December 2026. Can you confirm that you're happy to take this on for ₹12,000? A simple yes is enough."
- State: AWAITING_OFFER_ACCEPTANCE, current offer ₹12,000. A later "Yes, deal." → CONFIRMED ₹12,000.

## 3. ₹18,000 requested against a ₹14,000 maximum

- Reply: "I need ₹18,000 for this."
- Decision: COUNTER_MAX at exactly ₹14,000 ("The most Glowleaf can offer for this campaign is ₹14,000 …"). `counter_used = true`, state AWAITING_COUNTER_RESPONSE.
- Never: offering ₹18,000, offering ₹16,000, or confirming ₹14,000 without a yes.
- Follow-up "Still ₹18,000, sorry." → POLITE_DECLINE → DECLINED.

## 4. ₹14,000 accepted after the maximum counter

- State: AWAITING_COUNTER_RESPONSE, current offer ₹14,000, `counter_used = true`.
- Reply: "Okay, ₹14,000 works."
- Decision: CONFIRM ₹14,000 (ACCEPTED_OFFER). Summary `INV-001 | CONFIRMED | 14000` (`tests/slice3-money-language.test.ts`).

## 5. Conditional acceptance

- Reply: "Yes, if you can ship the serum by Friday."
- Reading: affirmative + condition.
- Decision: CLARIFY (first time) → "Will you take on 1 Reel and 2 Stories, to be posted by 15 December 2026, for ₹10,000 in total? Please reply yes or no." A second unclear reply → DECLINED.
- Never CONFIRMED: the yes depends on something Glowleaf has not agreed.

## 6. Paid advertising rights request

- Reply: "₹10,000 is fine but you'd need to whitelist my reel for paid ads."
- Reading: AD_USAGE rights request; brief has no usage terms.
- Decision: ESCALATE. One email to the manager, subject `ESCALATION [INV-001]`, including the creator's words and "Decision needed: whether Glowleaf grants reuse of the creator's content in paid ads for this collaboration, and on what terms." Nothing is sent to the creator.
- Result: ESCALATED; the fee acceptance is **not** recorded (`tests/slice4-rights-optout.test.ts`).

## 7. Campaign-specific decline

- Reply: "Thanks, but I'll pass on this campaign."
- Decision: DECLINE. No email, no suppression. The creator stays eligible for future campaigns.

## 8. Global opt-out

- Reply: "Unsubscribe me please, don't email me again."
- Decision: OPT_OUT → suppression row, all open invitations for this address (any active run) → DECLINED "opted out", queued reminders cancelled, no acknowledgement. A later upload never contacts this address (`tests/slice4-rights-optout.test.ts`).

## 9. Exclusivity

- Reply: "Sure, as long as it's an exclusive partnership."
- Decision: ESCALATE (EXCLUSIVITY) — escalation wins over the conditional yes.

## 10. Late reply

- State: NO_RESPONSE after cutoff. Reply: "Sorry for the delay — yes, happy to!"
- Result: stored as LATE_REPLY; outcome stays NO_RESPONSE; no email (`tests/slice5-silence-time.test.ts`).
