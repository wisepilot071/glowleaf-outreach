# What was tested

Live app: https://glowleaf-outreach-sigma.vercel.app · Manager home: https://glowleaf-outreach-sigma.vercel.app/manager

## How to re-run

```bash
npm install
npm test              # 153 automated tests, embedded Postgres, fake clock, test mailbox
npm run demo:mixed    # 7-invitation campaign end to end; prints RESULT: PASS
npx tsc --noEmit && npx eslint .
```

## Automated tests (153, all passing)

| Area | File | Tests | What it proves |
|---|---|---|---|
| First deal | `slice1-first-deal.test.ts` | 2 | Real workbook, INV-001 Riya Kapoor ₹10,000 → "yes" → CONFIRMED → exact `Creator outreach summary` |
| Workbook validation | `slice2-validation.test.ts` | 17 | Missing sheet, unknown creator ID, creator with no email, invitation with no manager email; one bad row blocks the whole upload; row-level corrections; no creator email sent |
| Money and reply language | `slice3-money-language.test.ts` | 40 | "Would ₹12,000 work?" → offer; "I confirm … for ₹12,000" → CONFIRMED; "I usually charge ₹18,000, but yes to your ₹10,000" → ₹10,000; per-reel, GST, deposits, ranges, other brands' offers; nothing above the maximum |
| Above the maximum | `over-max-after-counter.test.ts` | 8 | Maximum offered once; still asking more → polite decline → DECLINED; "thank you for offering ₹20,000 … I need ₹30,000" is read correctly |
| Rights and opt-out | `slice4-rights-optout.test.ts` | 7 | Exclusivity and ad reuse escalated separately as `ESCALATION [INV-xxx]`; fee + rights in one message still escalates; covered terms answered; opt-out survives re-upload |
| Silence and time | `slice5-silence-time.test.ts` | 8 | One reminder at +45 min, NO_RESPONSE at cutoff, summary within 2 h or sooner when all answered |
| Reliability | `slice6-reliability.test.ts` | 13 | Duplicate/late replies cannot reopen a closed invitation; outbox dedupe; retries; bounced opening → ESCALATED (never "no response") |
| Full mixed run | `slice7-mixed-run.test.ts` | 2 | Seven branches end in the exact summary; separate managers see only their own outcomes |
| Case brief examples | `brief-acceptance.test.ts` | 11 | Each example sentence from the case as an independent acceptance test |
| Rule scenarios | `skill-scenarios.test.ts` | 20 | Negotiation steps toward the maximum, clarification once, decline vs opt-out |
| Gmail sending/reading | `gmail.test.ts` | 8 | Threading, quoted-history stripping, only roster threads read |
| Webhooks and routes | `webhook-and-routes.test.ts` | 7 | Signed inbound webhook, scheduler token, run-scoped access |
| Email wording | `email-tone.test.ts` | 6 | Creator emails warm, correct fee/deliverables/deadline, private maximum never leaked |
| History and studio | `studio.test.ts` | 4 | Campaign history and sent-email views |

## Mixed campaign (`npm run demo:mixed`)

```
INV-001 | CONFIRMED | 10000
INV-002 | CONFIRMED | 11000
INV-003 | DECLINED | -
INV-004 | ESCALATED | -
INV-005 | DECLINED | -
INV-006 | NO_RESPONSE | -
INV-007 | DECLINED | -
```

Immediate acceptance, negotiate-then-accept, insists above the maximum twice, uncovered rights, twice unclear, total silence, opt-out.

## Live tests with real email

| Run | Date | What happened |
|---|---|---|
| LIVE-001 | 29 Nov 2026 | Upload, then browser closed. Reminder sent automatically, cutoff → NO_RESPONSE, `Creator outreach summary` delivered 1 h 46 min after upload |
| LIVE-002 | 1 Dec 2026 | Real Gmail replies: "propose ₹12,000" → offer ₹12,000 → "yes" → CONFIRMED 12000, summary delivered |
| LIVE-003 | 1 Dec 2026 | Sent from the manager's Gmail; replies read from the inbox → CONFIRMED 10000, summary sent |
| LIVE-004 | 1 Dec 2026 | Creator on a different Gmail asked ₹20,000 → one maximum offer ₹14,000 → accepted → CONFIRMED 14000 |
| LIVE-005 | 1 Dec 2026 | Three creators: one asked above the maximum, was offered the ₹20,000 maximum, then insisted on ₹30,000. That reply was asked for clarification instead of being closed; fixed so it now ends in a polite decline (regression tests in `over-max-after-counter.test.ts`). Another creator asked ₹20,000 (within maximum) → offer → "YES" → CONFIRMED 20000 |
| LIVE-006 | 1 Dec 2026 | Final check on the deployed fix: opening sent from Gmail, creator replied "Yes" from their inbox → CONFIRMED 10000, agreement email and `Creator outreach summary` (`LIVE-006 \| CONFIRMED \| 10000`) sent. Replies to earlier, removed campaigns in the same inbox were recognised as not belonging to any campaign and ignored |

## Interface checks

Laptop and phone (375 px, no sideways scrolling) for the upload page, run page, writing studio and manager home; validation error view; refresh restores the same run; manager home cards and Live/Completed filter checked locally and on production.
