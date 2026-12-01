# Email policy and templates

All templates live in `src/server/engine/render.ts`. Placeholders: `{first}` = first word of creator name, `{fee}` = `formatInr(paise)`, `{deadline}` = `formatDeadline(YYYY-MM-DD)` → `15 December 2026`. Every creator email ends with:

```
Thanks,
Glowleaf Partnerships

P.S. If this one isn't for you, just reply "stop" and we won't email you again.
```
(`BRAND_NAME` / `SIGN_OFF` env vars change the brand and sign-off.)

## Creator emails (subject always `[{invite_id}] {campaign}`)

Tone: warm, confident partnerships manager. Persuasion only from true, roster-grounded facts: the creator's niche, their own quoted rate, the real deliverables/deadline, and the fact that the maximum is the full approved budget. Never: invented urgency or scarcity, claims about other creators, product facts not in the brief, or promises the system cannot keep. Every email ends with one low-friction step: `A quick "yes" is all we need, and we'll confirm everything straight away.` (`EASY_YES`). Preview all templates: `npx tsx scripts/preview-emails.ts`. Guarded by `tests/email-tone.test.ts`.

| Kind | Function | Body core | Offer recorded |
|---|---|---|---|
| OPENING | `renderOpening` | Case wording kept verbatim ("Glowleaf would love to work with you on {campaign}. The fee is {fee} for {deliverables}, to be posted by {deadline}.") + niche line when the roster has one ("Your {niche} content is a natural fit for this campaign, and we'd be excited to have you on board.") + optional `Product:`/`Brief:` + confirm question + EASY_YES | standard fee |
| REMINDER | `renderReminder` | "Just following up on Glowleaf's invitation for {campaign}, in case it got buried in your inbox: {fee} for …" + "We'd really love to have you involved." + confirm question + EASY_YES | current offer |
| OFFER | `renderOffer` | "Thanks for getting back to us, and for being clear about what works for you. Good news: Glowleaf can offer {fee} for …" + confirm question + EASY_YES | the asked fee |
| STEP_OFFER | `renderStepOffer(b, fee, step, sig, askedPaise)` | Step 1: "Thank you for sharing your rate of {ask}, and for being so open with us. We really value the care you put into your work. We've gone back to our budget and we'd like to meet you part of the way: Glowleaf can raise the fee to {fee} for …"; step 2: "Thank you for coming back to us … we'd like to stretch further for you: Glowleaf can now offer {fee} for …". Never says "full budget" or "best offer" and never shows the max. + "We'd genuinely love to have you on {campaign}." + confirm question + EASY_YES | the step fee |
| COUNTER_MAX | `renderCounterMax(b, max, sig, askedPaise, gap)` | CLOSE: "Thank you so much for sharing your rate of {ask}. We're really close, and we'd love to make this work with you, so we've gone to the very top of our budget: Glowleaf can offer {max} for …"; AFTER_STEPS: "Thank you for your patience while we worked on this … We've stretched as far as we possibly can: Glowleaf can offer {max} for …"; DIRECT: "… We understand and respect the value you bring to every collaboration. The most Glowleaf can offer for this campaign is {max} for …". Always then "That is the full budget approved for this collaboration, so it is our best offer." + "We'd genuinely love to have you on {campaign}." + confirm question + EASY_YES | exactly max |
| CLARIFY | `renderClarify` | "Thanks so much for your reply." + reason-specific lead + "Will you take on {deliverables}, to be posted by {deadline}, for {fee} in total? A quick "yes" or "no" is perfect." | current offer |
| ANSWER | `renderAnswer` / `renderAnswerTerms` | "Great question." + answer from brief fields only, or "Thanks for asking." + "On {topic}, the brief says: {verbatim term}", then recap + confirm question + EASY_YES | current offer |
| AGREEMENT | `renderAgreement` | "Wonderful, thank you, that's confirmed: {fee} for …" + "We're excited to have you on {campaign}. The Glowleaf team will be in touch about next steps." | — |
| POLITE_DECLINE | `renderPoliteDecline` | "Thank you for being so open with us about your rate. {max} is the full budget we have for {campaign}, so we won't be able to go ahead together this time." + "We really appreciated the conversation and would be glad to work with you on a future Glowleaf campaign." | — |

Sign-off: "Warm regards,
{SIGN_OFF}" followed by the opt-out line. No acknowledgement is sent for OPT_OUT, DECLINE or DECLINE_UNCLEAR.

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

## Writing studio (house style, versioned)

- `/studio` lets a manager read every sent creator email (`listSentEmails`), leave feedback on it (`email_feedback`), and save new wording as a version (`email_styles`, migration `006_email_studio.sql`). Every new creator email is rendered with the latest version (`currentStyle`) and records it in `messages.style_version`.
- Editable: greeting, closing line after the question, sign-off, signature name, and one extra paragraph per email type. Placeholders: `{first_name}`, `{campaign}`, `{brand}`.
- Locked (always system-written): fee, deliverables, deadline, confirmation question, commercial sentences of each template, and the opt-out P.S. `normaliseStyle` (src/server/engine/style.ts) rejects numbers, money, links/emails, `<>`, unknown placeholders and a greeting without `{first_name}`, so feedback can change tone but never a commercial term or the max-fee rules.
- Tests: `tests/studio.test.ts`.
