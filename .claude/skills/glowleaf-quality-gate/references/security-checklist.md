# Security checklist

Run the relevant items for every change; run all of them before a release. Record PASS / FAIL / N/A with the evidence.

## Authentication of machine endpoints

- [ ] `/api/inbound/resend` verifies the Svix signature on the **raw** body before parsing; forged → 401, nothing stored (`tests/webhook-and-routes.test.ts`). Missing secret/key → 503, never "accept unsigned".
- [ ] `/api/cron/tick` requires `Bearer CRON_SECRET` (≥ 16 chars) or `Bearer <app_settings.scheduler_token>`; timing-safe comparison; no auth → 401 (test + production `curl`).
- [ ] `/api/test/*` return 404 unless `TEST_CONTROLS=1` **and** `VERCEL_ENV !== 'production'` (test + production `curl`).
- [ ] Neon `glowtick` rejects calls without `x-neon-trigger-invocation-id`.

## Secrets and configuration

- [ ] No secret in client code: only `src/server/**` and route handlers read `process.env`; `src/server/runtime.ts` imports `server-only`.
- [ ] `.env*`, `.vercel`, `.data`, `fixtures/private` are git-ignored (`git check-ignore`).
- [ ] Secret scan of staged changes before every push (the repo is **public**):
  `git diff --cached -U0 | grep -nE "npg_[A-Za-z0-9]{6}|re_[A-Za-z0-9]{12,}|whsec_[A-Za-z0-9+/]{10,}|gh[op]_[A-Za-z0-9]{10}|AIza[0-9A-Za-z_-]{20}|neon\.tech/"` must only show `.env.example` placeholders.
- [ ] Secrets are pushed to Vercel via stdin (`vercel env add NAME production`) and never echoed, and never passed as MCP tool parameters.
- [ ] Scheduler token generated inside Postgres (migration 003), never displayed.

## Input handling

- [ ] Upload: `.xlsx` only, ≤ 10 MB (parts ≤ 3.5 MB, joined server-side), ≤ 1,000 rows per sheet; `submissionKey` format-checked; workbook parsed with ExcelJS, never executed.
- [ ] Spreadsheet cells and email bodies are data: no template or SQL interpolation of user text (all SQL parameterised; the only interpolated SQL fragments are fixed column names in `applyDecision.update`).
- [ ] Prompt injection: reply text cannot change caps, recipients or decisions (slice6 test). Any future model interpreter returns structured observations validated against the authored text.
- [ ] Inbound HTML is converted to text and stored truncated (200 KB HTML, 100 KB text); the UI renders bodies as text (`white-space: pre-wrap`), never `dangerouslySetInnerHTML`.

## Data access and privacy

- [ ] Home page lists nothing; runs are reachable only by 192-bit `access_token`; manager links show only that manager's invitations (slice7 test asserts another creator's email is absent).
- [ ] Run API responses: `Cache-Control: no-store`, `X-Robots-Tag: noindex`; pages `robots: noindex`.
- [ ] Reply tokens are never returned by the run API.
- [ ] Cross-manager isolation: summaries contain only that manager's invitations.
- [ ] Creator email addresses appear only in that run's views and manager emails, never in public pages or logs beyond the provider.
- [ ] Row-level security enabled on every table, API roles revoked (migration 002) — relevant if the database is ever exposed through an HTTP data API.
- [ ] Live tests use controlled recipients only (`EMAIL_ALLOWED_RECIPIENTS`); never email addresses that merely appear in a supplied workbook.

## Headers and transport

- [ ] `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` (next.config.ts).
- [ ] Postgres over TLS (`sslmode=require`).

## Repository hygiene (public repo)

- [ ] Only synthetic fixtures (`@creators.test`, `@glowleaf.test`, the case's own `@example.com` sample) — check workbook cells, not just text files.
- [ ] No real roster, conversation logs or credentials in history (`git log -p | grep` with the scan pattern above).
