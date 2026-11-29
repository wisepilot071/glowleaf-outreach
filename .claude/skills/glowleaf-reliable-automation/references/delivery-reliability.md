# Delivery reliability, reconciliation and recovery

## Message statuses (direction OUT)

| Status | Set when | Shown in UI |
|---|---|---|
| `QUEUED` | intent recorded / waiting for retry | queued |
| `SENDING` | claimed by a worker (lock 2 min) | sending |
| `SENT` | provider accepted (has `provider_id`) | accepted by mail provider |
| `DELIVERED` | Resend `email.delivered` event | delivered |
| `FAILED` | permanent error or transient retries exhausted | Delivery needs attention |
| `UNKNOWN` | uncertain result after all retries | Delivery needs attention |
| `BOUNCED` | Resend `email.bounced`/`email.failed` | Delivery needs attention |
| `CANCELLED` | no longer applicable (opt-out, closed, cutoff) — `last_error` says why | not sent |

IN messages: `RECEIVED` (matched or late) or `IGNORED` (unmatched).

## Provider events (`/api/inbound/resend`)

1. Verify Svix signature on the raw body (`svix-id`, `svix-timestamp`, `svix-signature`, `RESEND_WEBHOOK_SECRET`); invalid → 401, nothing stored.
2. Insert `provider_events(event_id = svix-id)`; duplicate → 200 `{duplicate:true}`.
3. `email.received`: webhook has metadata only → fetch full body with `GET /emails/receiving/{email_id}` (needs a **full-access** API key), then `receiveInbound` (stored once by email id) and process.
4. `email.delivered` → DELIVERED. `email.bounced` / `email.failed` → BOUNCED + `handleDeliveryProblem`. `email.complained` → treated as opt-out. `email.delivery_delayed` → event logged only.
5. Processing error → delete the `provider_events` row and return 500 so Resend retries.

## Delivery problems → operational exceptions

`handleDeliveryProblem(msg, problem)`:
- creator email + invitation still open → ESCALATED, `final_reason = 'delivery problem: …'`, `delivery_problem` set, reminder cancelled, `ESCALATION [INV-xxx]` (delivery template) to the manager;
- invitation already terminal or run COMPLETE → record `delivery_problem` only (e.g. agreement bounced after CONFIRMED stays CONFIRMED);
- manager email (summary, escalation, validation) → event logged; visible in "Delivery needs attention".

A bounced or never-sent opening is never NO_RESPONSE.

## Inbound reliability

- Stored before processing (`receiveInbound`), so a crash mid-processing leaves `processed_at IS NULL`; `processPendingInbound` retries it on the next pass.
- The provider's `created_at` is kept as `received_at`; the pass processes stored replies before cutoffs.
- Matching never crosses creators (see `glowleaf-email-negotiation`).

## Failure-recovery playbooks

| Symptom | Check | Recovery |
|---|---|---|
| Openings stuck QUEUED | `select kind,status,attempts,last_error,next_attempt_at from messages where status in ('QUEUED','SENDING') order by seq;` | Fix credentials/provider; next tick retries with the same keys. If the cutoff passes first, invitations escalate as delivery problems. |
| Ticks not running | Neon `query_logs` for `neon-function/glowtick`; `curl -X POST /api/cron/tick` without auth must be 401 | Re-enable/recreate the trigger; due actions run on the next pass. |
| 401 from tick in function logs | token mismatch | Ensure `app_settings.scheduler_token` exists (migration 003); wait 60 s for caches. |
| Summary FAILED | run view "Delivery needs attention", `last_error` | Fix the address/provider; re-queue by setting the SUMMARY row back to `QUEUED` with `attempts = 0` (same dedupe key, so still one logical summary). |
| Inbound 503 "not configured" | `RESEND_API_KEY` must be full access; `RESEND_WEBHOOK_SECRET` set | Configure and redeploy. |
| Duplicate-looking emails | `select dedupe_key, count(*) …` | Impossible per key; check whether two different logical events (e.g. two replies) caused them. |

## Global suppression

`suppressions(email PK, reason, source_message_id, created_at)` is independent of runs: checked at upload (suppressed creators are DECLINED without contact) and before every creator send. Complaints and opt-outs from unmatched mail by a known creator address are also honoured.

## Manager-specific access

Each run has an unguessable `access_token` (192-bit) for the uploader and one `manager_views.token` per manager; `getRunView` filters invitations and summaries to that manager. Nothing lists runs. Tokens shorter than 16 or longer than 64 characters return null without a query.
