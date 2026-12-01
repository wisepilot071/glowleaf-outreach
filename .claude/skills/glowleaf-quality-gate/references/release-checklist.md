# Release checklist

Production: Vercel project `glowleaf-outreach` (team `sagar-1d03`), URL **https://glowleaf-outreach-sigma.vercel.app**. GitHub `wisepilot071/glowleaf-outreach` (public) is git-connected: a push to `main` deploys to production. Database: Neon `weathered-pine-08854785`.

## Before merge/push

1. `npx tsc --noEmit` — clean.
2. `npx eslint .` — clean.
3. `npm test` — all pass; record the counts.
4. `npm run demo:mixed` — `RESULT: PASS`.
5. `npm run build` — succeeds (stop the dev server first; both use `.next`).
6. Security checklist secret scan on staged changes.
7. Commit author `wisepilot071 <216493847+wisepilot071@users.noreply.github.com>`; message ends with the Claude co-author line.

## Database migrations

1. New file `migrations/00N_<name>.sql`; statements separated by `;` + newline; `DO` blocks on one line (see `splitSql`).
2. Locally: tests apply migrations to PGlite automatically.
3. Production: laptop DNS cannot reach Neon, so run `npx tsx scripts/print-migration-sql.ts`, apply only the new statements with the Neon MCP `run_sql_transaction`, and insert the id into `schema_migrations`.
4. Verify with `select id from schema_migrations order by id`.

## Environment variables (Production)

`DATABASE_URL`, `CRON_SECRET`, `APP_BASE_URL=https://glowleaf-outreach-sigma.vercel.app`; Gmail mode: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_ALLOWED_ACCOUNTS`, `TOKEN_ENCRYPTION_KEY`; Resend fallback: `RESEND_API_KEY`, `MAIL_FROM`, `INBOUND_DOMAIN`, `RESEND_WEBHOOK_SECRET`. `EMAIL_ALLOWED_RECIPIENTS` is **not set** in production (owner chose open sending). Env changes need a redeploy.

## Deploy

- `git push` (auto-deploy), or `npx -y vercel@63.1.2 deploy --prod --yes --scope sagar-1d03`.
- Confirm with `npx -y vercel@63.1.2 ls glowleaf-outreach --scope sagar-1d03` → newest Production deployment `Ready`.

## Production smoke tests

```bash
B=https://glowleaf-outreach-sigma.vercel.app
curl -s $B/ | grep -o "<title>[^<]*</title>"           # Glowleaf · Creator outreach
curl -s -o /dev/null -w "%{http_code}\n" $B/glowleaf-roster-template.xlsx   # 200
curl -s -w " %{http_code}\n" $B/api/runs/abcdefghijklmnopqrstuvwxyz012345   # 404
curl -s -w " %{http_code}\n" -X POST $B/api/cron/tick                       # 401
curl -s -w " %{http_code}\n" -X POST -d '{}' $B/api/test/reply              # 404
curl -s -w " %{http_code}\n" -X POST $B/api/inbound/resend                  # 503 until inbound configured, then 401 unsigned
```

Plus: rejected upload (non-xlsx) → 422 (proves DB connectivity); Neon `query_logs` shows `tick …: 200` within the last few minutes.

## Live provider proof (only with controlled recipients)

1. `npx tsx scripts/make-live-test-roster.ts <owner address>` → `fixtures/private/live-test.xlsx` (git-ignored).
2. Upload it to production; the run API must show the OPENING `SENT` with a Resend id.
3. Owner confirms receipt; with inbound configured, owner replies "yes" → run shows CONFIRMED and the summary arrives.
4. Record exactly what was observed and by whom; anything not observed stays "Not verified".

## Rollback

`npx -y vercel@63.1.2 rollback --scope sagar-1d03` (or promote the previous deployment in the dashboard). Migrations are additive; never drop columns in the same release that stops using them.
