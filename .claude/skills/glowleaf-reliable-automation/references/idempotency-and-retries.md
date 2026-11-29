# Idempotency, concurrency and retries

## Logical-send keys (`messages.dedupe_key`, unique)

| Send | Key | Created by |
|---|---|---|
| Opening | `opening:<invitationId>` | `submitRoster` |
| Reminder | `reminder:<invitationId>` | `runDueReminders` |
| Any reply to a creator email (offer, counter, clarify, answer, agreement, polite decline) | `reply:<inboundMessageId>` | `applyDecision` |
| Rights / limit escalation | `escalation:<invitationId>` | `applyDecision` |
| Delivery escalation | `delivery:<invitationId>` | `handleDeliveryProblem`, `runDueCutoffs` |
| Summary | `summary:<runId>:<managerEmail>` | `finalizeRun` |
| Validation notice | `validation:<submissionKey>:<managerEmail>` | `submitRoster` (invalid) |
| Inbound email (direction IN) | `in:<providerEmailId>` | `receiveInbound` |

`queueMessage` uses `insert … on conflict (dedupe_key) do nothing`, so replaying the code path is harmless.

## Upload idempotency

- `runs.submission_key` unique: the browser generates one key per deliberate submission; retries and double-clicks reuse it → `existing`.
- Concurrent identical submissions: the insert's `on conflict do nothing` lets exactly one create the run.
- Same file bytes (SHA-256) within 30 minutes with a new key → `recent_duplicate` (HTTP 409) unless `confirmNew=1`.

## Decision concurrency

`processInboundMessage`:
1. Load invitation (no lock), interpret (may be slow; never inside a transaction).
2. `decide()`.
3. Transaction: `SELECT … FOR UPDATE`; if `version` changed, abort and redo from step 1 (max 4 attempts); else `assertDecisionAllowed` and apply; every update bumps `version`.

So two simultaneous final replies produce exactly one decision path; the other is re-read against the new state (often becoming a LATE_REPLY). Test: `tests/slice6-reliability.test.ts` "two final replies at the same moment".

## Finalization exactly once

`finalizeRun`: lock the run row; proceed only if `status = 'ACTIVE'` and no open invitation; insert SUMMARY rows (unique keys); set COMPLETE. Four concurrent callers → one summary (`tests/slice6-reliability.test.ts` "two completion workers at once").

## Outbox claiming

```sql
update messages set status = 'SENDING', locked_until = $now + 2 min, attempts = attempts + 1
where id in (select id from messages
             where direction = 'OUT'
               and ((status = 'QUEUED' and (next_attempt_at is null or next_attempt_at <= $now))
                    or (status = 'SENDING' and locked_until < $now))
             order by seq limit 25
             for update skip locked)
returning *;
```

`seq` (bigserial) gives deterministic order (openings before escalations before summaries). A crashed worker's `SENDING` row is reclaimed after the lock expires and re-sent **with the same idempotency key**.

## Retry policy

| Result | Meaning | Action |
|---|---|---|
| `ok` | provider returned an id | `SENT`, `provider_id`, `sent_at`; OPENING moves invitation QUEUED → AWAITING_FIRST_REPLY |
| `transient` | 429, 409 (idempotent request in flight), 5xx | back to `QUEUED`, `next_attempt_at` = now + 1, 2, 4, 8, 15, 30 min |
| `uncertain` | network error/timeout after submit, 2xx without id | same as transient — the provider idempotency key reconciles it |
| `permanent` | other 4xx (bad address, restricted key, allowlist) | `FAILED` immediately |
| attempts ≥ 6 | exhausted | transient → `FAILED`, uncertain → `UNKNOWN` |

Resend keeps idempotency keys for 24 hours, far longer than the 60-minute retry window, so a resend of an accepted request returns the original id instead of sending again. Test: `tests/slice6-reliability.test.ts` "uncertain send result is reconciled by idempotency".

## Practical recipe: adding a new outbound email

1. Add a render function in `render.ts`.
2. Choose a dedupe key that names the logical event, not the attempt.
3. Queue it with `queueMessage` inside the transaction that records the state change; pass `offerPaise` + `capPaise` if it states a fee.
4. Add applicability rules to `cancellationReason` if it can become stale.
5. Test duplicate trigger, transient failure, and cancellation-after-state-change.
