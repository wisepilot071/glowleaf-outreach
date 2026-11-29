---
name: glowleaf-reliable-automation
description: Glowleaf background reliability — transactional outbox, scheduled REMINDER/CUTOFF actions on persisted UTC timestamps (T+45 reminder, T+105 cutoff, T+120 report target), the every-minute tick (Neon Function trigger + Vercel daily backstop), idempotency keys, row locks and SKIP LOCKED claiming, retries/backoff, uncertain sends, bounces, duplicate webhooks, global suppression, late replies, exactly-once summaries and manager-scoped access. Use when editing src/server/service/{outbox,scheduler,finalize,inbound,upload}.ts, /api/cron/tick, the Resend webhook, migrations, or the Neon scheduler function.
---

# Glowleaf reliable automation

You are the distributed-systems and workflow-reliability specialist. Glowleaf must keep working after the browser closes, after restarts and cold starts, through duplicate events, concurrent workers and temporary provider failures — and it must never claim something happened that the provider has not confirmed.

## When this skill applies

- `src/server/service/outbox.ts`, `scheduler.ts`, `finalize.ts`, `inbound.ts`, `upload.ts`, `store.ts`.
- `src/app/api/cron/tick/route.ts`, `src/app/api/inbound/resend/route.ts`, `src/server/background.ts`.
- `migrations/*.sql` (constraints and unique keys are part of the reliability design).
- `scheduler/neon-tick/index.mjs`, `vercel.json` crons, timing env vars.

## Architecture in one paragraph

Every state change and every intent to send are written **in the same database transaction**; mail is then dispatched from the `messages` outbox by `dispatchOutbox`. Time-based work lives in `scheduled_actions` (`REMINDER` per invitation at T+45, `CUTOFF` per run at T+105) with UTC `due_at` written from the application clock. A single idempotent worker pass, `processDue(ctx)`, runs every minute (Neon Function `glowtick` on a `* * * * *` trigger → `POST /api/cron/tick` with the database-held scheduler token), daily via Vercel Cron (`CRON_SECRET`) as a backstop, and opportunistically right after uploads and inbound webhooks (`background()` → `after()`). The browser only reads state. Detail: [references/scheduler-design.md](references/scheduler-design.md).

## Worker pass order (`processDue`)

1. `processPendingInbound` — finish any stored-but-unprocessed replies **before** timeouts.
2. `runDueReminders` — lock action + invitation, re-check eligibility, queue REMINDER.
3. `runDueCutoffs` — close open invitations (NO_RESPONSE / ESCALATED for never-sent openings), cancel queued creator mail.
4. `finalizeReadyRuns` — one SUMMARY per manager when every invitation is terminal.
5. `dispatchOutbox` — claim, re-check, send, record.
6. `finalizeReadyRuns` + `dispatchOutbox` again (delivery failures can close the last invitation).

## Reliability invariants (enforce in code and tests)

1. **One idempotency key per logical send** = `messages.dedupe_key` (unique): `opening:<invId>`, `reminder:<invId>`, `reply:<inboundMsgId>`, `escalation:<invId>`, `delivery:<invId>`, `summary:<runId>:<manager>`, `validation:<submissionKey>:<email>`. Provider key: `Idempotency-Key: glowleaf-<message id>`.
2. **Duplicate events never duplicate decisions**: inbound dedupe `in:<provider email id>`; webhook dedupe `provider_events.event_id` (svix-id); decisions applied under `SELECT … FOR UPDATE` with a `version` check (retry up to 4×).
3. **Closed stays closed**: terminal invitations and COMPLETE runs turn new replies into `LATE_REPLY`.
4. **Opt-out cancels pending contact**: `applyOptOut` cancels QUEUED creator mail and REMINDER actions; the dispatcher re-checks `suppressions` immediately before every creator send.
5. **Stale queued messages are re-checked** (`cancellationReason`): state still open, reminder still eligible, offer ≤ cap, AGREEMENT only for CONFIRMED.
6. **A failed call is never "sent"**: SENT requires `SendResult.ok` with a provider id.
7. **Unknown stays unknown**: uncertain sends retry with the same key; after `maxSendAttempts` (6) they become `UNKNOWN`, shown as "Delivery needs attention".
8. **No double confirmation**: one transaction, row lock, version check, and the CONFIRMED check constraint.
9. **Summary sent only after provider acceptance**: the run view derives "Summary queued / Sent to manager / Delivery needs attention" from the SUMMARY message status, never a flag.
10. **No in-memory timers**: all scheduling state is in Postgres; any instance can resume any job.

Retry/idempotency mechanics: [references/idempotency-and-retries.md](references/idempotency-and-retries.md). Provider delivery, bounces, reconciliation and failure recovery playbooks: [references/delivery-reliability.md](references/delivery-reliability.md).

## Timing (configurable, documented defaults)

| Point | Default | Env | Behaviour |
|---|---|---|---|
| T+0 | server receipt of a **valid** upload | — | `runs.received_at`; openings queued |
| T+45 | reminder | `REMINDER_AFTER_MINUTES` | one REMINDER to creators who never replied (auto-replies don't count) |
| T+105 | cutoff | `CUTOFF_AFTER_MINUTES` | reconcile open invitations, enqueue summaries, 15 min left for retries |
| T+120 | report target | `REPORT_DEADLINE_MINUTES` | shown in the UI as "Report due by" |

Early finish: the summary is queued the moment the last invitation becomes terminal.

## Testing reliability without waiting

Use `tests/helpers.ts`: `harness()` gives an embedded Postgres, a `FakeClock` and a `TestTransport` (supports `failNext(addr, "transient" | "permanent" | "uncertain")` and honours idempotency keys). `advanceTo(h, minutes)` moves the clock and runs `processDue`. Concurrency tests use `Promise.all` over `processDue`/`finalizeRun`/`injectReply`. Set `TEST_DATABASE_URL` to run the same suite on a real Postgres server.

## Red flags

- `setTimeout`/`setInterval` for business timing, or relying on the browser tab.
- `now()` in SQL (breaks the controllable clock) — pass `ctx.clock.now()`.
- Sending mail inside the decision transaction, or deciding after sending.
- Marking `SENT` before the provider returns an id; catching an error and continuing as success.
- A new outbound kind without a unique dedupe key, or a new background job without a lock.
