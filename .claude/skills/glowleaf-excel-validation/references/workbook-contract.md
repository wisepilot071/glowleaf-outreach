# Workbook contract

Verified against the supplied file `Copy of Glowleaf_Input_Template.xlsx` (two sheets, header in row 1, one example row in row 2, all cells text-formatted `@` except the two fee cells, which are plain numbers). A local copy lives at `fixtures/private/` (git-ignored) and `tests/slice1-first-deal.test.ts` checks it when present.

## Sheet `Creators`

| Header | Required value | Type / rule | Example |
|---|---|---|---|
| `creator_id` | yes | text, unique in sheet, kept as displayed (leading zeros kept) | `C001` |
| `name` | yes | text, trimmed | `Riya Kapoor` |
| `email` | yes | single valid address, lower-cased on import | `riya.kapoor@example.com` |
| `niche` | header yes, value optional | text | `Skincare` |
| `standard_fee` | yes | INR amount > 0, ≤ 2 decimals → integer paise | `10000` |
| `max_fee` | yes | INR amount > 0, ≥ `standard_fee` | `14000` |

## Sheet `Invitations`

| Header | Required value | Type / rule | Example |
|---|---|---|---|
| `invite_id` | yes | text, unique in sheet, no `[`, `]` or line breaks (it goes into `[INV-001]` subjects) | `INV-001` |
| `creator_id` | yes | must match exactly one Creators row that has an email | `C001` |
| `campaign` | yes | text, used verbatim in subjects and emails | `Glow Serum Launch` |
| `deliverables` | yes | text, used verbatim | `1 Reel and 2 Stories` |
| `post_deadline` | yes | `YYYY-MM-DD` text (or an Excel date cell formatted `yyyy-mm-dd`); anything else is rejected with the exact correction | `2026-12-15` (text in the template) |
| `manager_email` | yes | single valid address; the responsible manager for this invitation | `manager@example.com` |

### Optional Invitations columns

| Header (aliases) | Used for |
|---|---|
| `product` | Added to the opening email as `Product: …` and to brief answers |
| `brief` | Added as `Brief: …`; also checked for explicit exclusivity/usage terms |
| `exclusivity`, `exclusivity_terms` | Covered exclusivity term → answered from the brief instead of escalated |
| `usage_rights`, `usage_terms`, `ad_usage`, `content_usage` | Covered ad-usage term → answered from the brief instead of escalated |

The case PDF mentions "campaign and product" but the workbook has no product column; when only `campaign` is present, emails use the campaign text verbatim and never invent a product, ingredient, right or exclusivity term.

## Structural rules

- Sheets found by exact name, then case-insensitive trimmed name.
- Header row = first row with any non-blank cell. Header names are trimmed, lower-cased, spaces/hyphens → `_`.
- Duplicate header in one sheet → error.
- Fully blank rows (anywhere) are ignored. Rows with only whitespace count as blank.
- Cell values are read as displayed text for text fields (rich text, hyperlinks and `mailto:` are unwrapped; formulas use their cached result).
- Data limits: 1,000 rows per sheet, 10 MB file.

## What a valid upload produces

`ParseResult { ok: true, invitations: RosterInvitation[], creatorCount }`, each invitation carrying the visible row, position (workbook order, which is also summary order), resolved creator fields and fees in paise.
