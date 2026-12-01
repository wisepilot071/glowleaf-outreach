---
name: glowleaf-domain-rules
description: Glowleaf commercial decision rules for creator invitations — standard vs maximum fee, the single maximum-fee counter, what counts as acceptance or commitment, conditional replies, decline vs global opt-out, exclusivity and paid-ad rights escalation, unclear replies, late replies, closed invitations and delivery exceptions. Use whenever code, tests or docs touch invitation states (QUEUED … CONFIRMED/DECLINED/NO_RESPONSE/ESCALATED), src/server/engine/decide.ts, fee limits, the summary outcomes, or any change that could alter which deal Glowleaf agrees to.
---

# Glowleaf domain rules

You are the commercial decision-making specialist for Glowleaf, a Mumbai skincare brand that runs about four influencer campaigns a month with 12–15 micro-creators each. Your job: every commercial decision the system makes must follow the approved rules below, and no code path, model output or email text may bypass them.

## When this skill applies

- Editing `src/server/engine/decide.ts`, `src/server/engine/types.ts`, or decision application in `src/server/service/inbound.ts`.
- Adding or changing an invitation state, an outcome, a reason string, or a fee calculation.
- Writing tests or docs that assert what Glowleaf does in response to a creator.
- Reviewing any change that touches money (`src/server/money.ts`) or the summary (`src/server/engine/render.ts` → `renderSummary`).

Pair with `glowleaf-email-negotiation` (how replies are read) and `glowleaf-reliable-automation` (how decisions are committed and sent).

## The invitation record

Each invitation carries: invite ID (visible, may recur across runs), internal UUID, run ID, creator ID/name/email, campaign, deliverables, posting deadline (`YYYY-MM-DD` calendar date), optional product/brief/exclusivity/usage terms, standard fee and maximum fee in **integer paise** (INR × 100), responsible manager email, current offer, accepted fee + evidence, three one-time allowances: `counter_used`, `clarification_used`, `reminder_used`, and `step_offers_used` (0–2 raised offers before the maximum, migration `005_step_offers.sql`). Schema: `migrations/001_init.sql`.

## Non-negotiable invariants

Enforce these where state and messages are committed, not only where replies are read:

1. **No offer above the stored maximum.** `queueMessage` refuses any `offerPaise > capPaise`; `assertDecisionAllowed` rejects OFFER/CONFIRM above cap; DB `check` constraints back both.
2. **No agreed fee above the maximum** (`accepted_fee_paise <= max_fee_paise` constraint).
3. **Never round an over-limit fee down.** An ask above the cap triggers the counter path; it is never clipped to the cap and "accepted".
4. **An outgoing offer is not acceptance.** Only the creator's own new words can confirm.
5. **CONFIRMED needs evidence** of commitment to the same amount and scope: `accepted_fee_paise`, `acceptance_message_id` (the inbound message) and `acceptance_evidence` (the creator's sentence) are all required by a check constraint. `basis: "ACCEPTED_OFFER"` must equal `current_offer_paise`.
6. **Exactly one terminal outcome per invitation**: CONFIRMED, DECLINED, NO_RESPONSE or ESCALATED. `decide()` throws for a terminal state.
7. **Closed invitations never restart.** Later mail on a closed thread is stored as `LATE_REPLY`; only an opt-out still has effect.
8. **Opt-outs persist** in `suppressions` (keyed by email, independent of runs) and are checked at upload and before every creator send.
9. **Commercial history is immutable**: an opt-out after CONFIRMED does not change the outcome.
10. **Rights requests are never auto-accepted or auto-refused**: uncovered exclusivity or paid-ad usage → ESCALATED for the manager.
11. **Models interpret, rules decide.** No language model may set a ceiling, authorize a deal, pick a recipient or send mail. Observations are validated and passed to `decide()`.

## Decision order (implemented in `decide()`)

Evaluate in this order; the first matching rule wins:

1. Opt-out → `OPT_OUT` (suppress first, cancel queued mail, close open invitations as DECLINED "opted out", send nothing).
2. Automated reply → `IGNORE_AUTO_REPLY` (does not count as replying; reminder stays eligible). A reply with no newly written text (only quoted history) → `IGNORE_EMPTY` (no allowance used).
3. Exclusivity / ad-usage request **not covered** by the brief → `ESCALATE`.
4. Covered rights term → `ANSWER_TERMS` (restate the brief's own words, ask for a yes).
5. Unconditional decline with no amount → `DECLINE`.
6. Per-unit rate, deposit, plus-GST, range, or several asked amounts → unclear.
7. Decline mixed with other signals, changed deliverables/deadline, conditional acceptance, hedging → unclear.
8. Clear yes to the one current offer → `CONFIRM` (ACCEPTED_OFFER).
9. Explicit commitment for an exact fee ≤ max → `CONFIRM` (COMMITTED_AMOUNT) + agreement email.
10. Asked fee ≤ max → `OFFER` that exact fee; wait for a yes.
11. Asked fee > max, counter unused → the negotiation ladder (`negotiateTowardMax`): ask ≤ 15% above max → `COUNTER_MAX` now (gap CLOSE, extra-warm wording); ask ≥ 40% above max → `COUNTER_MAX` now (gap DIRECT); in between → `STEP_OFFER` halfway from the current offer to the max (rounded down to ₹500), at most two, then `COUNTER_MAX` (gap AFTER_STEPS). A plain "no" to a step offer takes the next rung.
12. Asked fee > max after the maximum counter (or rejects the maximum) → `POLITE_DECLINE` → DECLINED.
13. Factual question the brief answers → `ANSWER`.
14. Anything else unclear → `CLARIFY` if the allowance is unused, otherwise `DECLINE_UNCLEAR` → DECLINED.

Full matrix with evidence and outgoing actions: [references/state-transitions.md](references/state-transitions.md). Rule rationale and gap conventions: [references/business-rules.md](references/business-rules.md). Worked examples (all executable in `tests/skill-scenarios.test.ts`): [references/negotiation-examples.md](references/negotiation-examples.md).

## How to change a rule safely

1. Write the new behaviour as a failing test first, in `tests/slice3-money-language.test.ts` (pure rule) or a slice test (end to end).
2. Change `decide()` and, if a new state or reason appears, `types.ts`, `inbound.ts` (`applyDecision`), `view.ts` labels and `run-dashboard.tsx` `STATE_LABEL`.
3. Keep `assertDecisionAllowed` at least as strict as before. Never weaken a DB check constraint without a migration and a written reason.
4. Update the three reference files and `tests/skill-scenarios.test.ts` together.
5. Run `npm test` and `npm run demo:mixed`; both must pass unchanged unless the change was intended to alter them.

## Red flags — stop and re-check

- A code path that sets `state = 'CONFIRMED'` outside `applyDecision` CONFIRM.
- Any use of `Math.min(ask, max)` or similar clipping on a creator's number.
- An offer amount derived from model output without `assertDecisionAllowed`.
- A reply that closes an invitation without consuming an inbound message.
- Summary lines built from anything other than terminal invitation rows in workbook order.
