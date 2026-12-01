# Glowleaf test matrix

Status as of 2026-11-30 (97 vitest tests across 9 files: slices 1–7, webhook/routes, skill scenarios). "Level" uses the evidence levels in `SKILL.md`. Update this table whenever a behaviour or test changes.

## Excel

| Requirement | Test / evidence | Level |
|---|---|---|
| Valid upload (template shape) | slice1 "parses the supplied template shape…" | Integration |
| Real supplied workbook | slice1 "accepts the real supplied workbook…" (local file, git-ignored) | Unit |
| Missing sheet | slice2 "missing sheet" | Integration |
| Reordered columns, blank rows, leading zeros, Excel + ISO + written dates | slice2 "accepts reordered headers…" | Unit |
| Invalid final row after 14 valid rows | slice2 "one bad row after 14 valid rows…" | Integration |
| Duplicate identifiers | slice2 "duplicate IDs in each sheet" | Integration |
| Missing creator / unknown creator ID | slice2 "unknown creator ID…", "creator with no email" | Integration |
| Invalid email | slice2 "invalid email addresses and missing headers…" | Integration |
| Invalid fees | slice2 "bad fees…"; slice3 money helpers | Integration/Unit |
| Missing manager email + validation notice | slice2 "invitation with no manager email…", "no manager address anywhere…" | Integration |
| Browser upload + error view | local browser run, 2026-11-29 | Browser |
| Production upload rejection | `curl` bad file → 422 via live DB | Production |

## Negotiation

| Requirement | Test / evidence | Level |
|---|---|---|
| Standard fee acceptance | slice1; skill-scenarios 1 | Integration/Unit |
| Negotiated fee below cap | slice3 "a negotiated fee lower than the cap"; e2e "asks 12k → offer 12k…" | Unit/Integration |
| Exactly at cap / ₹14,001 over | slice3 "below cap, exactly at cap, and one rupee over" | Unit |
| Above-cap request → one counter | slice3 boundaries; skill-scenarios 8 | Unit |
| Repeated above-cap → polite decline | slice3; slice3 e2e (INV-002) | Unit/Integration |
| Acceptance after counter | slice3 "acceptance after the counter…" | Unit |
| Ambiguous / interest-only / hedged | slice3 "questions versus commitments" block | Unit |
| Conditional acceptance | slice3; skill-scenarios | Unit |
| Rights escalation (exclusivity, ads, both with fee) | slice4 rights block | Integration |
| Covered term answered from brief | slice4 "an explicitly covered term…" | Integration |
| Decline vs opt-out | slice4 decline/opt-out block | Integration |
| Quoted text, signatures, HTML | slice3 | Unit |
| Prompt injection in reply | slice6 "an instruction inside a creator email…" | Integration |

## Automation

| Requirement | Test / evidence | Level |
|---|---|---|
| Duplicate inbound event | slice6 "a replayed provider event…"; webhook test (svix-id replay) | Integration |
| Duplicate upload submission (incl. concurrent) | slice2 "a retried submission…" | Integration |
| Concurrent completion workers | slice6 "two completion workers at once…" | Integration |
| Simultaneous final replies | slice6 "two final replies at the same moment…" | Integration |
| Application restart after counter | slice6 "restart after the counter…" | Integration |
| Delayed scheduler / reply racing cutoff | slice5 "a timely reply stored before the cutoff…", "a reply racing the cutoff job…" | Integration |
| Reminder exactly at T+45, cutoff at T+105, summary ≤ 2 h | slice5 first test | Integration |
| Transient email failure | slice6 "transient outbound failure…" | Integration |
| Uncertain send result | slice6 "uncertain send result is reconciled…" | Integration |
| Permanent failure / bounce → ESCALATED | slice6 two tests; webhook bounce test | Integration |
| Late reply after final report | slice5 "late reply after the report is final…" | Integration |
| Reminder after opt-out cancelled | slice4 "global opt-out during a pending reminder…" | Integration |
| Every-minute scheduler in production | Neon function log `tick …: 200 in 643ms` (2026-11-29 18:43 UTC) | Live provider verified |
| Live opening email | Resend accepted id `01a2289e-…` (LIVE-001) | Live provider verified |
| Live reminder / summary (browser closed) | LIVE-001: reminder SENT 19:29 UTC, cutoff → NO_RESPONSE, summary `LIVE-001 \| NO_RESPONSE \| -` SENT 20:29:01 UTC (1 h 46 min after upload); Resend reports summary delivered | Live provider verified |
| Live delivery webhook | LIVE-002 opening marked DELIVERED via signed Resend webhook (2026-12-01) | Live provider verified |
| Live inbound reply round trip | LIVE-002 (2026-12-01): owner's real Gmail replies received via Resend webhook, matched by thread references; "propose ₹12,000" → OFFER ₹12,000; acceptance first misread (hard-wrapped line + restated offer) → fixed, regression-tested, redeployed; next "yes" → CONFIRMED ₹12,000, AGREEMENT delivered, summary `LIVE-002 \| CONFIRMED \| 12000` DELIVERED 05:37:16 UTC | Live provider verified |

| Gmail mode live round trip | LIVE-003 (2026-12-01): opening sent via Gmail API 06:12; owner's Gmail replies read by the inbox check (manual "Check for replies now" 06:28:55, 2 replies); CONFIRMED ₹10,000; agreement + summary `LIVE-003 \| CONFIRMED \| 10000` sent via Gmail 06:28:58; an empty quoted-only reply exposed the clarification gap → IGNORE_EMPTY added | Live provider verified |

| External recipient via Gmail (no allowlist) | LIVE-004 (2026-12-01): school Gmail → personal Gmail; creator asked ₹20,000 → one COUNTER_MAX ₹14,000; "happy to accept the offer of ₹14,000" → CONFIRMED ₹14,000; agreement to creator, summary `LIVE-004 | CONFIRMED | 14000` to the manager address; replies read via the run-page button | Live provider verified |

## Mixed campaign

`npm run demo:mixed` and slice7 "seven branches end in the exact summary…": immediate acceptance, negotiate-then-accept, repeated above-max, uncovered rights, two unclear, silence, opt-out. Expected lines:

```
INV-001 | CONFIRMED | 10000
INV-002 | CONFIRMED | 11000
INV-003 | DECLINED | -
INV-004 | ESCALATED | -
INV-005 | DECLINED | -
INV-006 | NO_RESPONSE | -
INV-007 | DECLINED | -
```

Plus slice7 mixed-manager test (one summary per manager, scoped links). Level: Locally simulated + Integration; also replayed through local test-mode controls in the browser.

## Frontend

| Requirement | Evidence | Level |
|---|---|---|
| Laptop layout | local + production screenshots | Browser |
| Mobile layout (375 px, no horizontal scroll) | local check `scrollWidth == innerWidth` | Browser |
| File upload (picker/drop, selected-file row) | local browser via DataTransfer | Browser |
| Validation errors view | local browser | Browser |
| Refresh persistence | local reload restored completed run | Browser |
| Expanded conversation | local, 11 entries for INV-003 | Browser |
| Completed state + exact summary + "Sent to manager" | local browser | Browser |
| Loading state (skeleton) / not-found state | implemented; not screenshot-verified | Not verified |
| Empty state ("No invitations in this view.") | implemented; not reachable through normal flow | Not verified |
| Keyboard: file input focusable, expand buttons with `aria-expanded` | code review + focus via script | Partially verified |
| Reduced motion | CSS `prefers-reduced-motion` block present; not emulated | Not verified |
| Contrast | measured: muted text fixed to ≥ 4.5:1 | Browser |

## Security

See `security-checklist.md`; webhook signature, cron auth, test-control gating and run-link 404 are covered by `tests/webhook-and-routes.test.ts` (Integration) and production `curl` checks (Production).
