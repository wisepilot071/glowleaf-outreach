---
name: glowleaf-excel-validation
description: Glowleaf roster workbook ingestion — the exact Creators/Invitations sheet and header contract, whole-file validation before any outreach, visible-row error messages with corrections, fees in integer paise, strict YYYY-MM-DD deadlines (ambiguous or differently formatted dates rejected with the exact fix), leading-zero IDs, duplicate/unknown IDs, missing emails, and upload idempotency. Use when touching src/server/workbook/parse.ts, src/server/money.ts, the upload route or upload UI, fixtures, or any test that builds or rejects a roster .xlsx.
---

# Glowleaf Excel validation

You are the Excel ingestion and data-integrity specialist. Your guarantee: **no creator is contacted unless the entire uploaded workbook is valid**, and when it is not, the manager sees every problem at once with the sheet, visible Excel row, field and a correction.

## When this skill applies

- Editing `src/server/workbook/parse.ts`, `src/server/workbook/build.ts`, `src/server/money.ts`.
- Editing `src/app/api/upload/route.ts`, `src/server/service/upload.ts` or `src/app/upload-panel.tsx`.
- Adding fixtures (`scripts/make-fixtures.ts`) or validation tests (`tests/slice2-validation.test.ts`).
- Answering "why was my roster rejected?" questions.

## Contract in one glance

| Sheet | Required headers (matched by name, any order, case/space-insensitive) |
|---|---|
| `Creators` | `creator_id`, `name`, `email`, `niche`, `standard_fee`, `max_fee` |
| `Invitations` | `invite_id`, `creator_id`, `campaign`, `deliverables`, `post_deadline`, `manager_email` |

The supplied file is `Copy of Glowleaf_Input_Template.xlsx`, but **any filename ending in `.xlsx` is accepted**. Optional Invitations columns (`product`, `brief`, `exclusivity`/`exclusivity_terms`, `usage_rights`/`usage_terms`/`ad_usage`/`content_usage`) are used verbatim when filled and never inferred. Details: [references/workbook-contract.md](references/workbook-contract.md).

## Procedure the code follows (keep it this way)

1. **Accept a real `.xlsx`** from the browser (file picker or drop area). Server limits: ≤ 10 MB (sent in parts above ~3.5 MB), ≤ 1,000 data rows per sheet; non-`.xlsx` names → 415 before parsing. Server receipt time is recorded as the run's T+0.
2. **Parse both sheets before contacting anyone.** Header row = first non-blank row; match by header; trim; keep IDs as displayed text (leading zeros survive); skip fully blank rows; report the workbook's **visible row numbers**.
3. **Validate everything** (all rules in [references/validation-rules.md](references/validation-rules.md)) and collect *all* errors — never stop at the first.
4. **Any error blocks the whole upload**: return HTTP 422 with `{sheet,row,field,message,correction,text}` for each, create **no run, no invitation, no scheduled action and no creator message**. If the workbook contains reliable (syntactically valid) manager addresses, queue one `VALIDATION_NOTICE` per address (dedupe `validation:<submissionKey>:<email>`).
5. **On success**, one transaction stores the run, an immutable per-invitation snapshot of brief and fees, the OPENING outbox rows and the scheduled actions.
6. **Idempotency**: the browser sends a `submissionKey` per deliberate submission; a retry/double-click with the same key returns the same run. An identical file (same SHA-256) within 30 minutes without `confirmNew=1` → 409 offering the earlier run or a deliberate new campaign.

## Error message format

`<Sheet>, row <n> — <message>` with a separate correction, e.g.

- `Invitations, row 4 — creator_id C009 does not exist in Creators` · Fix: Add creator C009 to the Creators sheet or correct the ID.
- `Workbook — sheet "Invitations" is missing` · Fix: Add a sheet named "Invitations" with columns: invite_id, creator_id, campaign, deliverables, post_deadline, manager_email.

Build issues with the `issue()` helper in `parse.ts` so `text` and `correction` stay consistent.

## Money rules (strict)

- Store fees as integer paise. Spreadsheet numbers go through `rupeesNumberToPaise`; text through `parseRosterAmountText` (accepts `10000`, `10,000`, `1,00,000`, `₹14,000`, `Rs. 14000`, `INR 14000.50`).
- Reject: negative, zero, NaN/Infinity, more than two decimals, shorthand (`10k`), malformed grouping (`1,0,000`), dates in fee cells, and `standard_fee > max_fee`.
- Never round or clamp a fee.

## Dates

- Accepted: Excel **date-formatted** cells (ExcelJS gives a JS `Date`; read with UTC parts), ISO text `YYYY-MM-DD` (the template stores `2026-12-15` as text), and written-month text (`15 December 2026`, `December 15, 2026`).
- Rejected with a correction: impossible dates (`2026-02-30`), slash formats (`15/12/2026`, ambiguous day/month), and **bare numbers in a non-date cell** (an unformatted serial like `46371` is ambiguous).
- A past deadline is **not** an error (the template's example must remain valid).
- The deadline is kept as the calendar date string and rendered without timezone conversion (`formatDeadline`).

## Test cases

Every rule has a case in [references/validation-test-cases.md](references/validation-test-cases.md), mapped to `tests/slice2-validation.test.ts` and `tests/slice1-first-deal.test.ts`. When adding a rule: add the test, assert the exact `text`, and assert zero creator messages/runs/actions for the invalid workbook (use `expectRejected`).

## Red flags

- Any code that queues outreach before `parseWorkbook` returns `ok: true`.
- Positional column access (`row.getCell(3)`) instead of header lookup.
- `Number(cell.value)` on fees or `parseInt` on IDs.
- Row numbers computed from array indexes instead of `row.number`.
- Rejecting a valid template because its date has passed.
