# Invitation state transition matrix

States (`src/server/engine/types.ts`): open = `QUEUED`, `AWAITING_FIRST_REPLY`, `AWAITING_OFFER_ACCEPTANCE`, `AWAITING_COUNTER_RESPONSE`, `AWAITING_CLARIFICATION`; terminal = `CONFIRMED`, `DECLINED`, `NO_RESPONSE`, `ESCALATED`.

"Any open" means any of the five open states. Decision names are `Decision["type"]` values from `decide()`; outgoing kinds are `messages.kind` values written by `queueMessage`.

## Lifecycle transitions (no creator reply involved)

| Current state | Trigger | Required evidence | Business decision | Outgoing action | Next state | Terminal |
|---|---|---|---|---|---|---|
| — | Valid workbook committed (`submitRoster`) | Whole workbook passed `parseWorkbook`; creator not in `suppressions` | Offer standard fee | `OPENING` queued (dedupe `opening:<invId>`), REMINDER action at T+45, run CUTOFF at T+105 | QUEUED | No |
| — | Valid workbook, creator suppressed | Row in `suppressions` | Do not contact | none | DECLINED ("opted out earlier; not contacted") | Yes |
| QUEUED | Provider accepted OPENING | `SendResult.ok` with provider id | — | — | AWAITING_FIRST_REPLY | No |
| QUEUED | OPENING permanently failed / retries exhausted / unknown | `FAILED` or `UNKNOWN` message status | Operational exception | `ESCALATION` to manager (dedupe `delivery:<invId>`) | ESCALATED ("delivery problem: …") | Yes |
| AWAITING_FIRST_REPLY | REMINDER action due (T+45) | Action PENDING; `creator_replied = false`; `reminder_used = false`; not suppressed | One reminder | `REMINDER` (dedupe `reminder:<invId>`), `reminder_used = true` | AWAITING_FIRST_REPLY | No |
| Any open | Bounce / failure event for a creator email | Resend `email.bounced`/`email.failed` matched by provider id | Operational exception | `ESCALATION` (dedupe `delivery:<invId>`) | ESCALATED | Yes |
| QUEUED | CUTOFF due (T+105) | Opening never accepted | Operational exception | `ESCALATION` (delivery) | ESCALATED | Yes |
| AWAITING_FIRST_REPLY (never replied) | CUTOFF due | `creator_replied = false` | Close | queued creator mail cancelled | NO_RESPONSE ("no reply to the invitation or the reminder") | Yes |
| Any other open | CUTOFF due | `creator_replied = true` | Close | queued creator mail cancelled | NO_RESPONSE ("no response to follow-up") | Yes |
| All terminal | `finalizeRun` | No open invitation in run; run ACTIVE | Report | `SUMMARY` per manager (dedupe `summary:<runId>:<manager>`); run COMPLETE | — | — |

## Reply-driven transitions (`processInboundMessage` → `decide()` → `applyDecision`)

| Current state | Trigger (observation) | Required evidence | Decision | Outgoing action | Next state | Terminal |
|---|---|---|---|---|---|---|
| Any open | Opt-out language / complaint | `optOut = true` from authored text | OPT_OUT | none; suppression row; queued creator mail CANCELLED in every run | DECLINED ("opted out") for every open invitation of that address | Yes |
| Any open | Automated reply | headers/subject/body auto-reply markers | IGNORE_AUTO_REPLY | none | unchanged (reminder still eligible) | No |
| Any open | Reply with no newly written text (only quoted history) | `authoredText` empty after stripping | IGNORE_EMPTY | none | unchanged (no allowance used) | No |
| Any open | Exclusivity / ad-usage not in brief | rights topic + quote; brief lacks term | ESCALATE | `ESCALATION` to manager (dedupe `escalation:<invId>`); reminder cancelled | ESCALATED ("rights question: …") | Yes |
| Any open | Rights term the brief covers | brief `exclusivity_terms` / `usage_terms` / `brief` text | ANSWER_TERMS | `ANSWER` quoting the brief + confirmation question | AWAITING_OFFER_ACCEPTANCE (from first-reply) or unchanged | No |
| Any open | Unconditional decline | decline phrase; no amount, condition or acceptance | DECLINE | none | DECLINED ("creator declined this campaign") | Yes |
| Any open with current offer | Clear yes, no other amount | affirmative, not interest-only, no negation, refs equal offer, evidence sentence | CONFIRM (ACCEPTED_OFFER) | `AGREEMENT` (dedupe `reply:<inboundId>`) | CONFIRMED at current offer | Yes |
| Any open | Commitment + one exact fee ≤ max | commitment phrase, amount not in a question | CONFIRM (COMMITTED_AMOUNT) | `AGREEMENT` | CONFIRMED at that fee | Yes |
| Any open | One asked fee ≤ max | single ASK amount | OFFER | `OFFER` at exactly the ask; `current_offer_paise` updated | AWAITING_OFFER_ACCEPTANCE | No |
| Any open, `counter_used = false` | One asked fee > max, gap ≤ 15% or ≥ 40%, or two step offers already made | single ASK amount > max | COUNTER_MAX (gap CLOSE / DIRECT / AFTER_STEPS) | `COUNTER_MAX` at exactly max; `counter_used = true` | AWAITING_COUNTER_RESPONSE | No |
| Any open, `counter_used = false`, `step_offers_used < 2` | One asked fee > max, gap between 15% and 40% | single ASK amount > max | STEP_OFFER | `STEP_OFFER` halfway from current offer to max (₹500 steps); `step_offers_used + 1`; `current_offer_paise` updated | AWAITING_COUNTER_RESPONSE | No |
| AWAITING_COUNTER_RESPONSE, `counter_used = false` | Rejects the step offer, no new amount | `negatesOffer = true` | STEP_OFFER (next rung) or COUNTER_MAX (AFTER_STEPS) | next rung or the maximum | AWAITING_COUNTER_RESPONSE | No |
| Any open, `counter_used = true` | Asked fee > max again | single ASK amount > max | POLITE_DECLINE | `POLITE_DECLINE` | DECLINED ("asked above the approved maximum after the maximum offer") | Yes |
| AWAITING_COUNTER_RESPONSE, `counter_used = true` | Rejects the maximum, no new amount | `negatesOffer = true` | POLITE_DECLINE | `POLITE_DECLINE` | DECLINED ("did not accept the maximum offer") | Yes |
| Any open | Factual question the brief answers | deadline / deliverables / fee / campaign / product question | ANSWER | `ANSWER` from brief fields + current offer | AWAITING_OFFER_ACCEPTANCE (from first-reply) or unchanged | No |
| Any open, `clarification_used = false` | Unclear / conditional / multiple amounts / scope change / hedge / interest only | reason string | CLARIFY | `CLARIFY` restating work and fee; `clarification_used = true` | AWAITING_CLARIFICATION | No |
| Any open, `clarification_used = true` | Unclear again | reason string | DECLINE_UNCLEAR | none | DECLINED ("still unclear after clarification: …") | Yes |
| Any open | Would send a 9th creator email | `maxCreatorEmailsPerInvitation` (8) reached | ESCALATE (operational) | `ESCALATION` to manager | ESCALATED | Yes |
| Any terminal, or run COMPLETE | Any reply | matched to invitation | none (LATE_REPLY) | none; opt-out still applied | unchanged | Yes |
| — | Reply that matches no invitation | wrong sender on reply address, ambiguous `[ID]`, unknown | none (UNMATCHED) | none; opt-out honoured if sender is a known creator | unchanged | — |

## Allowances (each one-time, per invitation, never shared)

| Flag | Set by | Effect when already set |
|---|---|---|
| `counter_used` | COUNTER_MAX | later over-cap ask → POLITE_DECLINE |
| `step_offers_used` (0–2) | STEP_OFFER | at 2, the next over-cap ask or "no" → COUNTER_MAX |
| `clarification_used` | CLARIFY | later unclear reply → DECLINE_UNCLEAR |
| `reminder_used` | reminder job | no second reminder |
