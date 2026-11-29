# Email policy and templates

All templates live in `src/server/engine/render.ts`. Placeholders: `{first}` = first word of creator name, `{fee}` = `formatInr(paise)`, `{deadline}` = `formatDeadline(YYYY-MM-DD)` → `15 December 2026`. Every creator email ends with:

```
Thanks,
Glowleaf Partnerships

If you'd prefer not to hear from Glowleaf about collaborations, reply "stop" and we won't email you again.
```
(`BRAND_NAME` / `SIGN_OFF` env vars change the brand and sign-off.)

## Creator emails (subject always `[{invite_id}] {campaign}`)

| Kind | Function | Body core | Offer recorded |
|---|---|---|---|
| OPENING | `renderOpening` | "Hi {first}, Glowleaf would love to work with you on {campaign}. The fee is {fee} for {deliverables}, to be posted by {deadline}." [+ `Product:` / `Brief:` lines] "Can you confirm that you're happy to take this on for {fee}?" | standard fee |
| REMINDER | `renderReminder` | "Just following up on Glowleaf's invitation for {campaign}: {fee} for {deliverables}, to be posted by {deadline}." + confirm question | current offer |
| OFFER | `renderOffer` | "Thanks for getting back to us. Glowleaf can offer {fee} for …" + confirm question + "A simple yes is enough." | the asked fee |
| COUNTER_MAX | `renderCounterMax` | "Thanks for letting us know. The most Glowleaf can offer for this campaign is {max} for …" + confirm question | exactly max |
| CLARIFY | `renderClarify` | reason-specific lead ("We need one total fee for the whole package…" / "We can only offer the package as briefed…" / "We want to be sure we've understood you correctly.") + "Will you take on {deliverables}, to be posted by {deadline}, for {fee} in total? Please reply yes or no." | current offer |
| ANSWER | `renderAnswer` / `renderAnswerTerms` | Answer from brief fields only (deadline, deliverables, fee, campaign/product — "The brief we have doesn't include further product details." when absent) or "On {topic}, the brief says: {verbatim term}", then recap + confirm question | current offer |
| AGREEMENT | `renderAgreement` | "Thank you, that's confirmed: {fee} for {deliverables}, to be posted by {deadline}. The Glowleaf team will be in touch about next steps." | — |
| POLITE_DECLINE | `renderPoliteDecline` | "Thank you for considering {campaign}. {max} is the most we can offer for this campaign, so we won't be able to go ahead this time. We'd be glad to work with you on a future campaign." | — |

No acknowledgement is sent for OPT_OUT, DECLINE or DECLINE_UNCLEAR.

## Manager emails

### `ESCALATION [{invite_id}]` (rights) — `renderRightsEscalation`
Contains: why ("A creator has asked about … which the brief does not cover. Nothing has been agreed or refused, and automated negotiation for this invitation has stopped."), invitation, creator name/ID/email, campaign, deliverables, posting deadline, fee under discussion with standard and approved maximum, the creator's words quoted, and "Decision needed: whether Glowleaf grants … for this collaboration, and on what terms. Please reply to the creator directly at …". One per invitation (dedupe `escalation:<invId>`).

### `ESCALATION [{invite_id}]` (delivery) — `renderDeliveryEscalation`
"An email to this creator could not be delivered, so there is no outcome to report…" plus the delivery state and "Decision needed: check the creator's email address and contact them directly, or drop this invitation." Dedupe `delivery:<invId>`.

### `Creator outreach summary` — `renderSummary`
Plain text, one line per invitation in workbook order, nothing else:
```
INV-001 | CONFIRMED | 12000
INV-002 | DECLINED | -
INV-003 | NO_RESPONSE | -
INV-004 | ESCALATED | -
```
Uppercase outcome; ungrouped fee (`formatPlain`, `12000.50` if paise) only for CONFIRMED; `-` otherwise. No greeting, bullets, table, currency sign, total or tracking text. One per manager per run.

## Sending rules

- Only `text` bodies are sent (no HTML), so providers do not inject markup into machine-checked bodies.
- `From` = `MAIL_FROM`. `onboarding@resend.dev` only delivers to the Resend account owner; real creators need a verified domain.
- `EMAIL_ALLOWED_RECIPIENTS`, when set, makes mail to anyone else fail permanently (live-test safety).
- Never send live test outreach to addresses that merely appear in a supplied workbook; use controlled recipients (`scripts/make-live-test-roster.ts`).
