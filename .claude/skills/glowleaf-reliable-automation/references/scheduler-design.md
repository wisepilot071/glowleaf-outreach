# Scheduler design

## Why not Vercel Cron alone

The Vercel team `sagar-1d03` is on the Hobby plan, whose cron runs at most once per day. The workflow needs minute-level resolution (T+45 reminder, T+105 cutoff, two-hour report). So:

| Trigger | Frequency | Auth | Role |
|---|---|---|---|
| Neon Function `glowtick` + schedule trigger `glowleaf-tick-every-minute` (`* * * * *` UTC) on project `weathered-pine-08854785`, branch `br-soft-sky-bivixr9d` | every minute | `Authorization: Bearer <app_settings.scheduler_token>` | primary |
| Vercel Cron `0 3 * * *` (`vercel.json`) | daily | `Authorization: Bearer $CRON_SECRET` (sent automatically by Vercel) | backstop |
| `background(() => processDue(...))` after `/api/upload` and `/api/inbound/resend` | per event | in-process | latency |

`/api/cron/tick` accepts either bearer (timing-safe compare; DB token cached 60 s per instance).

## Polled mailbox (Gmail mode)

`pollMailbox` runs at the start of every pass but only reads the inbox when: the last check is older than `mailboxPollIntervalMin` (default 60, env `MAILBOX_CHECK_MINUTES`); a REMINDER or CUTOFF action is due (so a waiting reply is always read before a timeout is applied); or it is forced by **Check for replies now** (`POST /api/runs/<token>/check`, one per 20 s). The last check time is `app_settings.mailbox_last_poll`. Test: `tests/gmail.test.ts` "hourly inbox check…".

## The scheduler token

Generated **inside Postgres** by `migrations/003_scheduler_token.sql` (`gen_random_uuid()` × 2, 64 hex chars), never printed or copied. The Neon function reads it through its injected `DATABASE_URL` over Neon's HTTP SQL endpoint (no npm dependencies), then calls the tick endpoint. To rotate: `update app_settings set value = replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','') where key = 'scheduler_token';` (instances pick it up within 60 s).

## The Neon function (`scheduler/neon-tick/index.mjs`)

- Rejects anything but `POST` with `x-neon-trigger-invocation-id` (Neon strips client-set `X-Neon-*` headers, so the header attests a trigger call).
- Env: `APP_BASE_URL` (non-secret). Deploy: zip `index.mjs`, `deploy_function` slug `glowtick`, runtime `nodejs24`.
- Logs `tick <scheduled_at>: <status> in <ms> <report>`; query with Neon `query_logs` (source `function`, service `neon-function/glowtick`).
- Verified live 2026-11-29 18:43 UTC: `200 in 643ms`.

## Scheduled actions

`scheduled_actions(id, run_id, invitation_id NULL, kind REMINDER|CUTOFF, due_at, status PENDING|DONE|CANCELLED, done_at, note)` with a unique index on `(run_id, coalesce(invitation_id, 0-uuid), kind)` so a run can never get two cutoffs or an invitation two reminders.

- Created in the upload transaction (`submitRoster`).
- Executed under `SELECT … FOR UPDATE` on the action row; a non-PENDING action is skipped, so two workers cannot both execute it.
- Skips are recorded as DONE with a `note` ("creator already engaged", "creator opted out", "opening email not yet sent").
- Reminders are cancelled on any reply, escalation, decline, opt-out, delivery problem or run completion.

## Clock

All times come from `ctx.clock.now()`:
- production: `systemClock`;
- tests: `FakeClock`;
- local test mode (`TEST_CONTROLS=1`, never on Vercel production): `offsetClock` from `app_settings.clock_offset_ms`, moved by `/api/test/clock`.

Stored as `timestamptz` (UTC). Displayed in IST (`Asia/Kolkata`) in the UI. Posting deadlines are calendar dates, not timestamps.

## Delayed scheduler / recovery

If ticks stop (Neon outage, deploy gap), nothing is lost: due actions stay PENDING with past `due_at`, and the next pass executes them in `due_at` order. Inbound replies received meanwhile are processed first in that pass, so a reply that arrived before the cutoff is not overridden by a late cutoff. The 15-minute gap between cutoff (T+105) and the report target (T+120) absorbs short delays and send retries.
