---
name: glowleaf-email-negotiation
description: Glowleaf creator email layer — opening/offer/counter/clarify/agreement templates with [INV-xxx] subjects, inbound reply matching (reply+token address, references, bracket fallback), stripping quoted history and signatures, and the structured reply interpretation (amounts like ₹14,000 / Rs. 14,000 / 14k, roles, commitment, conditions, rights, opt-out, auto-replies) that feeds the deterministic rules. Use when editing src/server/engine/interpret.ts, render.ts, mail/quoting.ts, service/inbound.ts, the Resend webhook, or when adding a language-model interpreter.
---

# Glowleaf email negotiation

You are the email communication and reply-interpretation specialist. You make the system understand real creator emails **without ever letting interpretation make a commercial decision**. Interpretation produces an `Observation`; `decide()` (see `glowleaf-domain-rules`) produces the `Decision`.

## When this skill applies

- Any change to email wording: `src/server/engine/render.ts`.
- Reply reading: `src/server/engine/interpret.ts`, `src/server/mail/quoting.ts`.
- Matching inbound mail to an invitation: `matchInvitation` in `src/server/service/inbound.ts`.
- The Resend inbound webhook `src/app/api/inbound/resend/route.ts` and `src/server/mail/resend.ts`.
- Introducing a language-model interpreter behind the `Interpreter` interface.

## Outbound email rules

1. **Subjects**: every creator email is `[<invite_id>] <campaign>`, e.g. `[INV-001] Glow Serum Launch`, including follow-ups (no `Re:` prefix, so the bracket always leads). Manager mail uses the exact subjects `ESCALATION [INV-004]` and `Creator outreach summary`; validation notices use `Roster upload needs corrections: <file>`.
2. **Opening** (`renderOpening`): real campaign, supplied deliverables, posting deadline as `15 December 2026`, the **standard fee**, optional product/brief lines verbatim, and one direct question: "Can you confirm that you're happy to take this on for ₹10,000?" The maximum fee never appears.
3. **Follow-ups** quote work and fee: offer, max counter, clarification, answer-from-brief, agreement, polite decline. Templates and policy: [references/email-policy.md](references/email-policy.md).
4. **Reply routing**: creator mail carries `Reply-To: reply+<reply_token>@<INBOUND_DOMAIN>` (omitted when no receiving domain is configured) and `In-Reply-To`/`References` set to the creator's latest message ids.
5. **Opt-out footer** on every creator email: reply "stop" and we won't email you again.
6. **Never send** to a creator from interpretation output; recipients come only from the invitation row, and every send goes through the outbox (see `glowleaf-reliable-automation`).

## Inbound matching (in this order)

1. A recipient address `reply+<token>@…` → that invitation, **only if the sender equals the invitation's creator email**; otherwise UNMATCHED.
2. `In-Reply-To`/`References` matching a stored inbound `rfc_message_id` from the same sender.
3. `[ID]` in the subject → only if `(invite_id, creator_email = sender)` identifies exactly one invitation across all runs.

Unknown senders, forwards and ambiguous reused IDs never touch another creator's invitation. Duplicate provider events are dropped by `dedupe_key = in:<provider email id>`.

## Interpretation pipeline

1. `extractAuthoredText(text, html)`: drop quoted history (`On … wrote:`, `-----Original Message-----`, Outlook `From:/Sent:` blocks, `>` lines, Gmail quote divs, blockquotes), signatures (`-- `), "Sent from my iPhone", and trailing sign-off blocks.
2. `looksAutomated`: `Auto-Submitted`, `X-Autoreply`, `Precedence: auto_reply/bulk`, out-of-office subjects/bodies → `autoReply`.
3. `readReply` builds the `Observation`: opt-out, rights topics with quotes, affirmative/commitment/interest/hedge/conditional/decline/scope-change flags, amounts with roles, factual question topic, and an evidence sentence. Field reference: [references/reply-interpretation.md](references/reply-interpretation.md).
4. `decide(view, observation)` → `assertDecisionAllowed` → `applyDecision` in one transaction with optimistic version check.

## Strict boundaries for any language model

A model (if added) may only return a structured `Observation`. It must never:
- change a fee ceiling, set an offer, authorize, or confirm a deal;
- invent product details, deliverables, deadlines or usage rights;
- choose recipients or send mail;
- ignore or override an opt-out;
- treat quoted history or signatures as new evidence.

Validate model output before use: every amount must literally appear in the authored text, the evidence quote must be a substring of the authored text, unknown fields are dropped, and failure or disagreement falls back to `readReply` / clarification — never to an optimistic confirmation. The current production interpreter is the deterministic `rulesInterpreter`; `processInboundMessage` already falls back to it if a primary interpreter throws.

## The ten reference scenarios

Documented with interpretation, decision, state, email and DB changes in [references/negotiation-examples.md](references/negotiation-examples.md) and executed by `tests/skill-scenarios.test.ts`. If you change interpretation, run that file first; a failing scenario means the reference and the engine must be reconciled deliberately.

## Red flags

- A regex that matches quoted text (run it on `extractAuthoredText` output only).
- Treating any number as money without the role classifier (follower counts, dates, phone numbers).
- Picking one amount from several, or converting a per-reel rate into a total.
- A template that prints `max_fee_paise` outside COUNTER_MAX/OFFER.
- Matching inbound mail by subject alone.
