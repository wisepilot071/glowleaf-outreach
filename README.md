# Glowleaf creator outreach

Glowleaf (a Mumbai skincare brand) runs about four influencer campaigns a month, 12–15 micro-creators each. This app replaces nine days of manual emailing:

1. The brand manager uploads one Excel roster. No login.
2. Every creator receives an ordinary email offering their **standard fee** for the campaign's deliverables and posting deadline.
3. Creators reply in their own words. The app reads each reply, agrees fees **up to that creator's approved maximum**, negotiates step by step toward the maximum when asked for more (offering the maximum only once), and asks once for clarification when a reply is unclear.
4. Requests for **exclusivity** or **reuse of content in ads** that the brief doesn't cover go to the manager as `ESCALATION [INV-xxx]`. Nothing is agreed or refused on her behalf.
5. Within two hours of upload, sooner if everyone has answered, the manager gets one email titled `Creator outreach summary` with one line per invitation.

Creators never visit a portal. The manager's only normal action is the upload; **Manager home** (`/manager`) shows every uploaded campaign as a card with its creators, confirmations and committed spend.

## Quick start (local, no accounts needed)

```bash
npm install
npm test               # 153 automated tests (parser, rules, scheduler, reliability, webhook, full mixed run) — see TESTING.md
npm run demo:mixed     # replays a 7-invitation branching campaign end to end and prints the result
npm run dev            # http://localhost:3074
```

Without `DATABASE_URL`, the app uses an embedded Postgres (PGlite) under `.data/`. Without `RESEND_API_KEY` (or with `MAIL_TRANSPORT=test`) emails are recorded in the database and shown in the run view, not delivered. Put `TEST_CONTROLS=1` in `.env.local` to get **test mode controls** on the run page: deliver a simulated creator reply (through the same inbound code path as real mail) and move the app clock forward (+15 / +45 / +105 min). Test controls are refused on Vercel production.

Synthetic rosters: `npm run fixtures` writes `fixtures/mixed-campaign.xlsx`, `fixtures/invalid-four-pdf-cases.xlsx` and `public/glowleaf-roster-template.xlsx`.

## Upload contract

Any filename ending in `.xlsx`, at most 10 MB (larger files are uploaded in parts) and 1,000 rows per sheet. Sheets and headers, matched by header name, so column order doesn't matter:

| Sheet | Required columns |
|---|---|
| `Creators` | `creator_id`, `name`, `email`, `niche`, `standard_fee`, `max_fee` |
| `Invitations` | `invite_id`, `creator_id`, `campaign`, `deliverables`, `post_deadline`, `manager_email` |

Optional `Invitations` columns, used verbatim only when filled: `product`, `brief`, `exclusivity` (or `exclusivity_terms`), `usage_rights` (or `usage_terms`, `ad_usage`). Nothing about the product, usage rights or exclusivity is ever inferred.

Validation runs on the whole workbook **before anyone is contacted**. One bad row anywhere blocks the upload. All problems are listed together with sheet, visible row number, field and a correction, e.g. `Invitations, row 4 — creator_id C009 does not exist in Creators`. Checks include missing sheets or headers, duplicate IDs, the same creator invited to the same campaign twice, one email address under two creator IDs, unknown creators, creators without email, invitations without a manager email, invalid addresses, fees (INR, held as integer paise; no negative, non-finite, shorthand like `14k`, ambiguous grouping or more than two decimals), `standard_fee <= max_fee`, and deadlines (must be `YYYY-MM-DD` like the template; `20-12-2026`, `05/06/2026`, `15 December 2026` or an Excel short-date cell is rejected with the exact correction, e.g. "If you mean 20 December 2026, write it as 2026-12-20"; a past date is not an error). IDs keep leading zeros. Fully blank rows are ignored. When the workbook contains a valid manager address, that manager also receives one validation notice. Creators get nothing.

A double-click or network retry reuses the browser's submission key and returns the same run. Uploading an identical file again within 30 minutes asks the manager whether to open the earlier run or deliberately start a new campaign.

## Negotiation rules

The reply interpreter (`src/server/engine/interpret.ts`) only *describes* the newly written text of a reply: acceptance, commitment, amounts and their role (asked total, Glowleaf's offer, usual rate, another brand's offer, per-reel rate, deposit, plus-GST, range), conditions, hedges, questions, rights requests, opt-outs, auto-replies. Quoted history, signatures and HTML are stripped first. The deterministic rules (`src/server/engine/decide.ts`) decide what happens, in this order:

| Reply | Action |
|---|---|
| Stop contacting me | Suppress the address first (survives future uploads), cancel queued mail including reminders, close open invitations as `DECLINED` (reason "opted out"), send nothing |
| Out-of-office / automated | Ignored; it is not a response |
| Exclusivity or ad reuse not covered by the brief | `ESCALATED`, one `ESCALATION [INV-xxx]` to that invitation's manager, negotiation stops (even if the same email accepts the fee) |
| Covered by the brief | Restate the brief's term and ask for a clear yes |
| Unconditional decline | `DECLINED` |
| Clear yes to the one current offer | `CONFIRMED` at that offer |
| Explicit commitment to deliver for an exact fee ≤ maximum | `CONFIRMED` at that fee, agreement email sent |
| Asks for a fee ≤ maximum | Offer exactly that fee, wait for a yes |
| Asks ≤ 15% above the maximum | Offer the maximum straight away, warmly (once) |
| Asks ≥ 40% above the maximum | Offer the maximum straight away (once) |
| Asks between 15% and 40% above the maximum | Up to two raised offers (halfway to the maximum each time, ₹500 steps), then the maximum once |
| Still above the maximum after the maximum offer | Polite decline, `DECLINED` |
| Unclear, conditional, several amounts, per-deliverable rate, changed deliverables | One clarification; a second unclear reply → `DECLINED` |
| Factual question the brief answers | Answer from the brief, keep the invitation open |

Invariants are enforced where state and mail are committed, regardless of interpretation: no offer or agreed fee above the stored maximum (database check constraints too); `CONFIRMED` requires an exact fee plus the creator's own words as evidence; the maximum counter, clarification and reminder are separate one-time allowances per invitation; closed invitations never reopen. Text inside a creator email cannot change these rules.

### Conventions where the case leaves a gap

| Situation | Convention |
|---|---|
| No reply to the invitation or its one reminder | `NO_RESPONSE` |
| Replied earlier, then silent after an offer or clarification | `NO_RESPONSE` (reason "no response to follow-up"); no reminder after engagement |
| Opt-out | Shown as `DECLINED`; "opted out" stored as the reason |
| Reply after the report is final | Kept as a late message; report unchanged; opt-outs still honoured |
| Opening email bounced or permanently failed | `ESCALATED` with the delivery state, sent to the manager as an operational exception; never "no response" |
| Several managers in one workbook | One summary per manager with only their invitations, plus a manager-only view link per manager |

## Timing

Measured from server receipt of a valid upload, all timestamps UTC in the database:

| Default | Env var |
|---|---|
| Single reminder to silent creators at **T+45 min** | `REMINDER_AFTER_MINUTES` |
| Open invitations closed and summary queued at **T+105 min** | `CUTOFF_AFTER_MINUTES` |
| Report deadline shown in the UI: **T+120 min** | `REPORT_DEADLINE_MINUTES` |

The summary goes out as soon as every invitation has an outcome. Work never depends on the browser: a background tick (`/api/cron/tick`) runs every minute, and also right after each upload and inbound email. Replies already received are processed before any timeout is applied.

## Manager email formats

Escalation, one per invitation needing a decision. Subject `ESCALATION [INV-004]`. The body names the creator, campaign, deliverables, deadline, fee under discussion, the creator's words, and the decision needed.

Summary, exactly one per manager. Subject `Creator outreach summary`. Plain text, workbook order:

```text
INV-001 | CONFIRMED | 12000
INV-002 | DECLINED | -
INV-003 | NO_RESPONSE | -
INV-004 | ESCALATED | -
```

Every creator email's subject starts with the bracketed invite ID, e.g. `[INV-001] Glow Serum Launch`.

## Reliability

- Every outgoing email is first written to an **outbox** (`messages`) with a unique key per logical send (opening, reminder, reply to a specific inbound message, escalation, summary) in the same transaction as the state change.
- The dispatcher claims rows with `FOR UPDATE SKIP LOCKED`, re-checks suppression and invitation state immediately before sending, and passes `Idempotency-Key: glowleaf-<message id>` to Resend. Retries after timeouts or 5xx/429 use the same key, so an email the provider already accepted is not sent twice. Backoff is 1, 2, 4, 8, 15, 30 minutes.
- Statuses are honest: `QUEUED`, `SENDING`, `SENT` (accepted by provider), `DELIVERED` (delivery event), `FAILED`, `UNKNOWN`, `BOUNCED`, `CANCELLED`. The run view shows "Summary queued", "Sent to manager" or "Delivery needs attention" from these, never from a flag.
- Inbound emails are stored once by provider id, processed under a row lock with optimistic versioning, and retried by the tick if processing was interrupted.

**Inspecting a missed or failed send.** Open the run link and expand the invitation. Each email shows its status and last provider error, and a red "Delivery needs attention" panel lists failures. In SQL: `select kind, to_addr, status, attempts, last_error from messages where direction = 'OUT' and status in ('FAILED','UNKNOWN','BOUNCED','QUEUED') order by seq;`

## Privacy and access

The home page lists nothing. Each run is reachable only through its unguessable link (`/runs/<192-bit token>`); each manager also gets a link that shows only their invitations. Webhooks are Svix-signature-verified, and the scheduler endpoint needs a bearer token. All keys stay in server environment variables. Row-level security is enabled on every table with no policies (`migrations/002_lockdown.sql`). The repository contains only synthetic data; the supplied workbook and any `.env*` files are git-ignored.

## Deployment (Vercel + Neon + Resend)

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string (pooled) |
| `RESEND_API_KEY` | Resend key. **Full access** is needed to read received emails; a send-only key can only send |
| `RESEND_WEBHOOK_SECRET` | Signing secret of the Resend webhook |
| `MAIL_FROM` | Sender, e.g. `Glowleaf Partnerships <partnerships@your-domain>` (`onboarding@resend.dev` delivers only to the Resend account owner) |
| `INBOUND_DOMAIN` | Receiving domain; creators reply to `reply+<token>@INBOUND_DOMAIN` |
| `EMAIL_ALLOWED_RECIPIENTS` | Optional safety list for live tests; other recipients fail permanently |
| `CRON_SECRET` | Bearer secret for Vercel's daily backstop cron |
| `APP_BASE_URL` | Public URL, used in validation notices |

Steps:

1. **Database.** Apply `migrations/*.sql` in order (`npm run db:migrate` with `DATABASE_URL` in `.env.production.local`, or `npx tsx scripts/print-migration-sql.ts` and run the statements in the Neon SQL editor). Migration 003 generates the scheduler token inside the database.
2. **Every-minute scheduler.** Vercel Hobby cron runs only daily (kept as a backstop in `vercel.json`). The minute-level tick comes from a **Neon Function with a schedule trigger**: deploy `scheduler/neon-tick/index.mjs` as function `glowtick` on the database's branch with env `APP_BASE_URL`, then add a schedule trigger `* * * * *` targeting it. The function reads the scheduler token through its injected `DATABASE_URL` and calls `POST /api/cron/tick`.
3. **Email in and out (Resend).** In Resend, find the account's receiving address domain (Emails → Receiving → ⋯ → Receiving address, `<id>.resend.app`) and set it as `INBOUND_DOMAIN`. Create a webhook to `https://<app>/api/inbound/resend` for `email.received`, `email.delivered`, `email.bounced`, `email.complained`, `email.failed` and `email.delivery_delayed`, and set its signing secret as `RESEND_WEBHOOK_SECRET`. Use a full-access API key. To email real creators, verify a sending domain and set `MAIL_FROM` to it.
4. Deploy (`vercel deploy --prod`), then upload a roster to check.

## Gmail mode (Google OAuth)

When `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `TOKEN_ENCRYPTION_KEY` are set and a mailbox is connected, the app sends every email **from that Gmail account** (so any creator address in the roster can be emailed) and reads creator replies **from its inbox**. Everything else — validation, negotiation rules, scheduler, escalations, summary — is unchanged.

- **Connect**: either set `GOOGLE_REFRESH_TOKEN` (a token with `gmail.send` + `gmail.readonly` issued for the same client) or use **Connect Gmail** (`/api/google/connect`), which only accepts accounts in `GOOGLE_ALLOWED_ACCOUNTS`. Refresh and access tokens are stored AES-256-GCM encrypted in `mail_accounts`.
- **Sending**: Gmail API `messages.send`; each invitation's follow-ups continue the same Gmail thread (`invitations.thread_ref`). Before sending, the app searches Sent for its own Message-ID so a send whose response was lost is not repeated.
- **Receiving**: the inbox is checked **every 5 minutes** (`MAILBOX_CHECK_MINUTES`, default 5), so a reply is normally answered within about 5 minutes, **always right before a reminder or cutoff is applied**, and on demand with **Check for replies now** on the run page (one manual check per 20 s). Messages since connection are considered in **every folder**: Inbox, Spam, Trash, archived mail and labels (copies that only sit in Sent are skipped). Only mail **in a known invitation thread or from a roster creator address** is fetched and stored; any other mail is skipped after a metadata check and only its id is remembered. The app's own sends that land in the inbox are skipped. Bounce notices from `mailer-daemon` in an invitation thread escalate that invitation as a delivery problem.
- **Status**: the home page shows the masked sending address; if Google revokes the token, the account is marked `needs_reconnect` and sends retry until it is reconnected.
- Gmail has no delivery events, so a sent email shows "accepted by mail provider", not "delivered".
- Gmail sending limits apply (about 500/day for personal accounts, 2,000/day for Workspace).

## Code map

```
src/server/workbook/parse.ts     Excel contract and whole-file validation
src/server/money.ts              strict INR ↔ paise
src/server/engine/interpret.ts   reply reader → structured observation
src/server/engine/decide.ts      business rules + invariant guard
src/server/engine/render.ts      every email template (creator, escalation, summary, validation)
src/server/service/upload.ts     transactional run creation
src/server/service/inbound.ts    matching, decision application, opt-outs
src/server/service/outbox.ts     dispatcher, retries, delivery problems, delivery events
src/server/service/scheduler.ts  reminders, cutoff, tick
src/server/service/finalize.ts   one summary per manager, exactly once
src/app/api/*                    upload, run view, Resend webhook, cron tick, test-only controls
scheduler/neon-tick/index.mjs    the every-minute Neon scheduler function
tests/                           slices 1–7 + webhook/route tests
```
