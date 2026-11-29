# Ten reference reply scenarios

Context for all: `INV-001`, Riya Kapoor, Glow Serum Launch, 1 Reel and 2 Stories by 15 December 2026, standard ₹10,000, maximum ₹14,000, state AWAITING_FIRST_REPLY, current offer ₹10,000, no allowances used. Each scenario is asserted in `tests/skill-scenarios.test.ts` (block "glowleaf-email-negotiation"). "Confidence" is stated as the explicit ambiguity flags the deterministic interpreter sets (it has no numeric score).

Common DB effects of any processed reply: the inbound `messages` row gets `invitation_id`, `run_id`, `processed_at`, `authored_text`, `interpretation` (observation + decision JSON) and `match_method`; `invitations.creator_replied = true`, `version + 1`, `last_action`, `updated_at`; the pending REMINDER action is CANCELLED; an `events` row is written.

---

### 1. "Yes, ₹10,000 works."
- **Interpretation**: affirmative; amounts `[₹10,000 OFFER_REF]`; evidence "Yes, ₹10,000 works."
- **Ambiguity**: none.
- **Decision**: CONFIRM ₹10,000, basis ACCEPTED_OFFER.
- **State**: CONFIRMED.
- **Email**: AGREEMENT — "Thank you, that's confirmed: ₹10,000 for 1 Reel and 2 Stories, to be posted by 15 December 2026…"
- **DB**: `accepted_fee_paise = 1000000`, `acceptance_message_id` = inbound id, `acceptance_evidence` set, `final_reason = 'accepted the offer'`, `closed_at`; AGREEMENT queued with dedupe `reply:<inboundId>`.

### 2. "Would ₹12,000 work?"
- **Interpretation**: amounts `[₹12,000 ASK, inQuestion]`; not affirmative (question).
- **Ambiguity**: none (a question about one total).
- **Decision**: OFFER ₹12,000.
- **State**: AWAITING_OFFER_ACCEPTANCE.
- **Email**: OFFER — "Glowleaf can offer ₹12,000 for 1 Reel and 2 Stories… A simple yes is enough."
- **DB**: `current_offer_paise = 1200000`, `current_offer_message_id` = new OFFER message.

### 3. "I confirm for ₹12,000 and the stated deliverables."
- **Interpretation**: commitment ("I confirm"); amounts `[₹12,000 ASK]`.
- **Decision**: CONFIRM ₹12,000, basis COMMITTED_AMOUNT (₹12,000 ≤ ₹14,000).
- **State**: CONFIRMED. **Email**: AGREEMENT at ₹12,000.
- **DB**: `accepted_fee_paise = 1200000`, `final_reason = 'committed to the deliverables for an exact fee'`.

### 4. "I usually charge ₹18,000, but yes to ₹10,000."
- **Interpretation**: affirmative; amounts `[₹18,000 PRIOR, ₹10,000 OFFER_REF]`.
- **Decision**: CONFIRM ₹10,000 (ACCEPTED_OFFER). The usual rate is ignored.
- **State**: CONFIRMED. **Email**: AGREEMENT at ₹10,000.

### 5. "Yes, interested."
- **Interpretation**: affirmative "Yes" but `interestOnly = true`; no amount.
- **Ambiguity**: interest without accepting the fee.
- **Decision**: CLARIFY.
- **State**: AWAITING_CLARIFICATION. **Email**: CLARIFY — "Will you take on 1 Reel and 2 Stories, to be posted by 15 December 2026, for ₹10,000 in total? Please reply yes or no."
- **DB**: `clarification_used = true`.

### 6. "Yes, if you can use my content in paid ads."
- **Interpretation**: rights `[AD_USAGE]`; also affirmative + conditional (irrelevant once rights are found).
- **Decision**: ESCALATE (brief has no usage terms), fee under discussion ₹10,000.
- **State**: ESCALATED. **Email**: manager `ESCALATION [INV-001]` only; nothing to the creator.
- **DB**: `final_reason = 'rights question: paid ad usage'`, `closed_at`; ESCALATION queued with dedupe `escalation:<invId>`.

### 7. "Please stop contacting me."
- **Interpretation**: `optOut = true`.
- **Decision**: OPT_OUT.
- **State**: DECLINED (reason "opted out") for this and every other open invitation of this address.
- **Email**: none.
- **DB**: `suppressions` row inserted first; queued creator messages for the address → CANCELLED; reminder actions cancelled.

### 8. "I can do it for ₹16,000."
- **Interpretation**: commitment ("I can do it for"); amounts `[₹16,000 ASK]`.
- **Decision**: COUNTER_MAX ₹14,000 — a commitment above the cap is never confirmed.
- **State**: AWAITING_COUNTER_RESPONSE. **Email**: COUNTER_MAX "The most Glowleaf can offer for this campaign is ₹14,000…"
- **DB**: `counter_used = true`, `current_offer_paise = 1400000`.

### 9. "My usual rate is ₹18,000, but I can accept ₹14,000."
- **Interpretation**: amounts `[₹18,000 PRIOR, ₹14,000 ASK]`; `commitment = false` ("I can accept" is not in the commitment vocabulary).
- **Decision**: OFFER ₹14,000 and wait for a clear yes (conservative).
- **State**: AWAITING_OFFER_ACCEPTANCE. **Email**: OFFER at ₹14,000.
- **Note**: a candidate improvement is adding "I can accept" to the commitment vocabulary, which would confirm here directly; change the engine, this scenario and its test together.

### 10. "No, thank you."
- **Interpretation**: `decline = true`; no amount.
- **Decision**: DECLINE (campaign only).
- **State**: DECLINED ("creator declined this campaign"). **Email**: none. **DB**: no suppression.
