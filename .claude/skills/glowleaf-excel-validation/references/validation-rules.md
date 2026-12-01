# Validation rules

Every rule produces a `ValidationIssue { sheet, row, field, message, correction, text }`. `text` is `"<sheet>, row <n> — <message>"`, or `"<sheet> — <message>"` for whole-sheet or workbook problems. All issues are returned together; any issue rejects the whole upload.

| # | Rule | Where | Message (as implemented) | Correction |
|---|---|---|---|---|
| 1 | File must be a readable `.xlsx` | Workbook | `could not be read as an Excel .xlsx file` | Save as Excel Workbook (.xlsx) |
| 1a | Filename must end `.xlsx`; size ≤ 10 MB (sent in ≤ 3.5 MB parts above ~3.5 MB) | upload route | 415 / 413 JSON message | Upload the roster workbook only |
| 2 | Sheet exists | Workbook | `sheet "Invitations" is missing` | Add the sheet with the listed columns |
| 3 | Sheet not empty | sheet | `is empty` | Add a header row |
| 4 | Required header present | sheet, header row | `column "max_fee" is missing` | Add the column (expected list) |
| 5 | Header not duplicated | sheet, header row | `header "email" appears more than once` | Delete the duplicate |
| 6 | At least one data row | sheet | `has no creator rows` / `has no invitation rows` | Add rows |
| 7 | ≤ 1,000 data rows | sheet | `has more than 1000 rows` | Split the file |
| 8 | `creator_id` present and unique | Creators row | `creator_id C001 is used more than once` (both rows reported) | Unique IDs |
| 9 | `name` present | Creators row | `name is empty` | Enter the name |
| 10 | Creator email present | Creators row | `creator C002 has no email address` | Enter the email |
| 11 | Creator email valid | Creators row | `email "x" is not a valid email address` | Single address |
| 12 | Fees present | Creators row | `standard_fee is empty` | Enter rupees |
| 13 | Fee numeric, finite, ≤ 2 decimals, not shorthand, valid grouping | Creators row | `standard_fee is negative`, `… "10k" is not a plain rupee amount`, `… has more than two decimal places`, `… "1,0,000" has ambiguous digit grouping`, `… is a date, not an amount` | Plain rupee amount |
| 14 | Fee > 0 | Creators row | `standard_fee must be greater than zero` | Positive amount |
| 15 | `standard_fee <= max_fee` | Creators row (field `max_fee`) | `standard_fee is higher than max_fee` | Raise max or lower standard |
| 16 | `invite_id` present, unique, no brackets/newlines | Invitations row | `invite_id INV-001 is used more than once` | Unique, letters/digits/dashes |
| 17 | `creator_id` resolves to exactly one creator | Invitations row | `creator_id C009 does not exist in Creators` / `… matches more than one row in Creators` | Add/correct creator |
| 18 | Resolved creator has an email | Invitations row | `creator C002 has no email address in Creators (row 3)` | Add the email |
| 19 | `campaign`, `deliverables` present | Invitations row | `campaign is empty` | Enter text |
| 20 | `manager_email` present | Invitations row | `invitation INV-002 has no manager email` | Enter manager address |
| 21 | `manager_email` valid | Invitations row | `manager_email "x" is not a valid email address` | Single address |
| 22 | `post_deadline` present | Invitations row | `post_deadline is empty` | Enter YYYY-MM-DD |
| 23 | `post_deadline` written as YYYY-MM-DD and real | Invitations row | `post_deadline "2026-02-30" is not a real calendar date`, `… "20-12-2026" is not in the YYYY-MM-DD format used by the template`, `… "05/06/2026" … is ambiguous: it could mean 5 June 2026 or 6 May 2026`, `… is formatted as an Excel date, not written as YYYY-MM-DD like the template (…)`, `… is a plain number (46371), not a date` | Exact ISO date for the user's meaning ("If you mean 20 December 2026, write it as 2026-12-20."); both readings for ambiguous dates |

## Deliberately accepted

- Reordered columns and extra columns.
- Leading/trailing spaces anywhere (trimmed); mixed-case emails (lower-cased).
- IDs like `007` typed as text, or as a number formatted with leading zeros (the displayed text is used).
- Only `YYYY-MM-DD` text, or an Excel date cell whose own format is `yyyy-mm-dd` (it displays identically). Owner decision 2026-12-01: day-first/month-first text, written-month dates and Excel short-date cells are rejected with the exact correction, because Excel locale settings make them ambiguous and the deadline is quoted to creators verbatim.
- Past deadlines.
- `₹`, `Rs.`, `INR`, Indian or western grouping in fee text.
- The same creator invited more than once (each invitation gets its own reply token).

## Manager notification on rejection

- Errors are always returned to the uploading browser.
- Manager addresses from Invitations rows that pass the email check are "reliable"; each gets one `VALIDATION_NOTICE` (subject `Roster upload needs corrections: <filename>`) listing every problem and fix, stating that no creator was contacted. If no reliable address exists, nothing is emailed.
- Creator outreach for an invalid workbook: **zero** messages, **zero** scheduled actions, **zero** runs.

## Repeated entries (owner decision 2026-12-01)

- Invitations: the same `creator_id` invited to the same `campaign` twice (case and spacing ignored) → `Invitations, row N — creator C002 is invited to "fashwash Launch" twice (already on row 3 as INV-002)`; Fix: "Keep one invitation per creator per campaign: delete this row, or merge its deliverables and deadline into row 3." The same creator in a different campaign is allowed.
- Creators: the same email (case ignored) under two creator IDs → `Creators, row N — email … is repeated: it is already used by creator C002 on row 3`.
- Both block the whole upload like every other error (tests: slice2 "repeated entries…").
