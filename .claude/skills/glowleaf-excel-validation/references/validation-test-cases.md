# Validation test cases

Every case asserts both the error text and the absence of outreach (no `runs`, `scheduled_actions` or `CREATOR` messages, nothing sent to `@creators.test`). The helper `expectRejected()` in `tests/slice2-validation.test.ts` does both. Build workbooks with `buildRoster` / `buildWorkbook` from `src/server/workbook/build.ts`; never commit real roster data.

| Requirement | Input | Expected | Test |
|---|---|---|---|
| Actual XLSX upload, valid | Synthetic copy of the template row | run created, `[INV-001] Glow Serum Launch` sent with ₹10,000, CONFIRMED after "Yes" | slice1 "parses the supplied template shape…" |
| Real supplied workbook | `fixtures/private/Copy of Glowleaf_Input_Template.xlsx` (local only) | `ok: true`, C001/INV-001 values, 1,000,000 / 1,400,000 paise | slice1 "accepts the real supplied workbook…" |
| Not an xlsx | CSV bytes | `Workbook — could not be read as an Excel .xlsx file` | slice2 "not an xlsx at all" |
| Missing sheet | Only Creators | `Workbook — sheet "Invitations" is missing` | slice2 "missing sheet" |
| Missing required column | Creators without `max_fee` | `Creators, row 1 — column "max_fee" is missing` | slice2 "invalid email addresses and missing headers…" |
| Reordered columns | Both sheets shuffled, padded headers | parses; values correct | slice2 "accepts reordered headers…" |
| Blank trailing rows | Empty rows after data | ignored | slice2 "accepts reordered headers…" |
| Duplicate creator IDs | C001 twice | both rows reported | slice2 "duplicate IDs in each sheet" |
| Duplicate invitation IDs | INV-001 twice | `Invitations, row 3 — invite_id INV-001 is used more than once` | slice2 "duplicate IDs in each sheet" |
| Unknown creator ID | INV-003 → C009 | `Invitations, row 4 — creator_id C009 does not exist in Creators` | slice2 "unknown creator ID…" |
| Missing creator email | C002 email blank | Creators row 3 + Invitations row 3 errors | slice2 "creator with no email" |
| Missing manager email | INV-002 manager blank | `Invitations, row 3 — invitation INV-002 has no manager email`; one notice to the other, reliable manager | slice2 "invitation with no manager email…" |
| No reliable manager at all | only row has no manager | errors returned, zero messages | slice2 "no manager address anywhere…" |
| Invalid emails | `not-an-email`, `boss@@glowleaf` | invalid-address errors | slice2 "invalid email addresses…" |
| Invalid date | `2026-02-30` in row 16 after 14 valid rows | `Invitations, row 16 — post_deadline "2026-02-30" is not a real calendar date`; whole upload blocked | slice2 "one bad row after 14 valid rows…" |
| Excel date cell formatted yyyy-mm-dd | `Date.UTC(2026,11,15)` | `2026-12-15` | slice2 "accepts reordered headers…" |
| Excel short-date cell (real upload 2026-12-01) | `Date.UTC(2026,11,20)` with format `mm-dd-yy`, shown as 20-12-2026 | rejected; "If you mean 20 December 2026, type it as text: 2026-12-20 …" | slice2 "an Excel date cell shown as dd-mm-yyyy…" |
| Non-ISO text dates | `20-12-2026`, `05/06/2026`, `15 December 2026`, `2026/12/20`, `2026-1-5`, `31-02-2026`, `next friday` | each rejected with its exact correction; ambiguous ones list both readings | slice2 "deadline must be YYYY-MM-DD…" |
| ISO date string | `"2026-12-15"` | `2026-12-15` | slice2 "accepts reordered headers…" |
| Written-month date | `"15 December 2026"` | `2026-12-15` | slice2 "accepts reordered headers…" |
| Past date | `2020-01-15` | accepted | slice2 "does not reject the supplied example…" |
| Leading zeros | creator_id `007` | kept as `007` | slice2 "accepts reordered headers…" |
| Negative fee | `-5` | `standard_fee is negative` | slice2 "bad fees…" |
| Shorthand / ambiguous fee | `10k`, `1,0,000` | rejected with the value quoted | slice2 "bad fees…" |
| Non-finite / >2 decimals | `14000.555` | `max_fee has more than two decimal places` | slice2 "bad fees…"; money helpers in slice3 |
| Text fee with symbol | `₹8,000` | 800,000 paise | slice2 "accepts reordered headers…" |
| Standard > max | 15000 / 14000 | `standard_fee is higher than max_fee` | slice2 "bad fees…" |
| Optional brief columns | `product`, `usage_rights` | stored verbatim, others null | slice2 "uses optional product/brief columns…" |
| Retry same submission | same `submissionKey` twice, and concurrently | one run; second call `existing` | slice2 "a retried submission…" |
| Identical file, new key | within 30 min | `recent_duplicate` (409) unless `confirmNew` | slice2 "a retried submission…" |

## Not yet covered by an automated test (add when touching the area)

- Unformatted Excel serial number in `post_deadline` → "is a plain number (…), not a date".
- Hyperlinked email cells (`mailto:`) — handled in `cellText`, untested.
- 1,000-row limit and 10 MB route limit (parts joined in order; incomplete uploads refused — tests/studio.test.ts).
