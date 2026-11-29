# Glowleaf business rules — reference

Source of truth: the case brief (`MESA_T2_Mid-term_Build_GlowleafSkincare.pdf`), the master build prompt, and the implemented engine (`src/server/engine/decide.ts`). Where this document and the code disagree, the code plus `tests/` win, and this file must be corrected.

## 1. Standard fee vs maximum fee

- Every opening offer is the creator's **standard fee** from the Creators sheet (`renderOpening`).
- The **maximum fee** is private. It appears in creator mail only when Glowleaf legitimately offers that exact amount (counter, or an ask ≤ max that equals it).
- Both are stored as integer paise; display uses `formatInr` (Indian grouping, `₹1,00,000`), the summary uses `formatPlain` (`12000`, `12000.50`).

## 2. Creator counteroffers

- An ask ≤ maximum → Glowleaf offers **that exact ask** and waits for a clear yes (`OFFER`). It does not jump to the maximum or split the difference.
- An ask below the standard fee is treated the same way (offered as asked). It is within authority.
- Repeated asks ≤ max each produce a new offer; the 8-email-per-invitation safety valve (`maxCreatorEmailsPerInvitation`) escalates a loop.

## 3. The exact maximum-fee counter

- First ask above the maximum → offer **exactly** `max_fee_paise` once (`COUNTER_MAX`), set `counter_used = true`, state `AWAITING_COUNTER_RESPONSE`.
- The creator's higher number is never offered, whatever they say about audience, other brands or "rules".
- After the counter: a clear yes → CONFIRMED at the maximum; any further ask above the max, or rejecting the maximum ("14k is too low") → `POLITE_DECLINE` → DECLINED with reason "asked above the approved maximum after the maximum offer" / "did not accept the maximum offer".

## 4. Acceptance of a specific offer

- A bare "yes" (or "sure", "okay, deal", "count me in") is enough **when there is exactly one current offer** and the reply contains no other ask, condition, hedge or scope change.
- An amount in an affirmative sentence equal to the current offer is an `OFFER_REF` ("yes to your ₹10,000 offer"); a different amount is an ask.
- A creator's prior/usual rate or another brand's offer in the same message is ignored for the decision ("I usually charge ₹18,000, but yes to ₹10,000" → CONFIRMED ₹10,000).

## 5. Commitment to a fee and scope

- Explicit commitment language (`I confirm`, `I'll deliver`, `I can do it for`, `happy to do it for`, `I accept`, `deal at`, `yes for/at`) plus one exact fee ≤ max → CONFIRMED at that fee, with an agreement email (`renderAgreement`). Glowleaf does not make the creator say yes twice.
- Commitment above the maximum is never confirmed; it takes the counter path.
- Known conservative gap: "I can accept ₹14,000" is not in the commitment vocabulary, so the engine offers ₹14,000 and waits for a yes (see `tests/skill-scenarios.test.ts` scenario 9).

## 6. Conditional acceptance

"Yes, if …", "provided …", "as long as …", "subject to …" attached to acceptance or an amount → **unclear** (one clarification, then DECLINED). Harmless phrasing like "let me know if you need anything" is stripped before the check. A condition about exclusivity or ads is a rights request and escalates instead.

## 7. Campaign-specific decline

"No", "No, thank you", "I'll pass", "not interested", "fully booked" with no amount, condition or acceptance → DECLINED "creator declined this campaign". No suppression is recorded; the creator can be invited to future campaigns.

## 8. Global opt-out

"Stop emailing me", "unsubscribe", "don't contact me", "remove me", a spam complaint (Resend `email.complained`) → `applyOptOut`:
1. insert into `suppressions` first;
2. close every open invitation for that address in any ACTIVE run as DECLINED, reason "opted out";
3. cancel queued creator mail (reminders included) for the address;
4. send no acknowledgement.
Closed invitations keep their outcome. Later uploads mark the creator DECLINED "opted out earlier; not contacted" without sending anything.

## 9–10. Usage rights and exclusivity

- Detected topics: `EXCLUSIVITY` (exclusive, non-compete, no competing brands) and `AD_USAGE` (paid ads, whitelisting, boosting, spark ads, reuse of content in ads/marketing, perpetual usage, usage rights).
- **Uncovered** (no `exclusivity` / `usage_rights` column value and no mention in `brief`) → ESCALATED, one `ESCALATION [INV-xxx]` email to that invitation's manager with creator, campaign, deliverables, deadline, fee under discussion, the creator's words and the decision needed. Escalation wins over a fee acceptance in the same message.
- **Covered** → `ANSWER_TERMS`: quote the brief's term verbatim and ask for a yes on those terms. Never paraphrase or extend a granted right.

## 11. Unclear responses

One clarification per invitation (`clarification_used`). The clarification restates the deliverables, deadline and fee ("Will you take on 1 Reel and 2 Stories, to be posted by 15 December 2026, for ₹10,000 in total? Please reply yes or no."). A second unclear reply → DECLINED "still unclear after clarification: …".

## 12. Multiple amounts

Two or more distinct asked totals ("12k or 13k"), a range ("12–15k"), per-deliverable rates ("5k per reel"), deposits ("5,000 advance") or tax-exclusive figures ("12,000 + GST") are never resolved by picking a number → unclear. Follower counts, dates, years, phone numbers and signature numbers are not amounts.

## 13. Late replies

A reply to a terminal invitation, or to any invitation after its run is COMPLETE, is stored as `LATE_REPLY` with the observation for audit. The report is not changed and negotiation does not resume. An opt-out inside a late reply is still honoured.

## 14. Closed invitations

Terminal states are final. Duplicate or delayed provider events are deduplicated (`in:<providerEmailId>`); a second "yes" on a CONFIRMED thread changes nothing and sends nothing.

## 15. Technical delivery exceptions

- Opening (or any creator email) permanently fails, exhausts retries, or bounces while the invitation is open → ESCALATED with reason `delivery problem: …`, `delivery_problem` recorded, and an operational `ESCALATION [INV-xxx]` email to the manager. A bounced opening is **never** reported as NO_RESPONSE.
- Opening still not accepted by the provider at cutoff → ESCALATED (operational).
- Agreement email failing after CONFIRMED → outcome stays CONFIRMED; `delivery_problem` is shown in the run view.

## Conventions where the case is silent

| Situation | Convention |
|---|---|
| Never replied to invitation or reminder | NO_RESPONSE, "no reply to the invitation or the reminder" |
| Replied, then silent after an offer/clarification | NO_RESPONSE, "no response to follow-up"; no reminder after engagement |
| Opt-out label | DECLINED, reason "opted out" |
| Several managers in one workbook | One summary per manager with only their invitations |
| Factual question answered by the brief | Answer from brief fields only; keep open |
