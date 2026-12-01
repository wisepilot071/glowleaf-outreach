import { addMinutes } from "../clock";
import type { Queryable } from "../db/types";
import { renderDeliveryEscalation } from "../engine/render";
import { isTerminal } from "../engine/types";
import type { Ctx } from "./context";
import { finalizeRun } from "./finalize";
import { briefOf, cancelPendingReminder, isSuppressed, loadInvitation, loadRun, logEvent, managerReviewUrl, mapMessage, queueMessage, type MessageRow } from "./store";

const BACKOFF_MIN = [1, 2, 4, 8, 15, 30];

/** Kinds that only make sense while negotiation is still open. */
const NEEDS_OPEN = new Set(["OPENING", "REMINDER", "OFFER", "STEP_OFFER", "COUNTER_MAX", "CLARIFY", "ANSWER"]);

export interface DispatchReport {
  sent: number;
  failed: number;
  retrying: number;
  cancelled: number;
  unknown: number;
}

/** Claims due messages so two workers never submit the same message at the same time. */
async function claim(ctx: Ctx, limit: number): Promise<MessageRow[]> {
  const now = ctx.clock.now();
  const lockUntil = addMinutes(now, 2);
  const r = await ctx.db.query(
    `update messages set status = 'SENDING', locked_until = $2, attempts = attempts + 1
     where id in (
       select id from messages
       where direction = 'OUT' and (
         (status = 'QUEUED' and (next_attempt_at is null or next_attempt_at <= $1))
         or (status = 'SENDING' and locked_until < $1)
       )
       order by seq
       limit $3
       for update skip locked
     )
     returning *`,
    [now, lockUntil, limit],
  );
  return r.rows.map(mapMessage).sort((a, b) => a.seq - b.seq);
}

/** Re-checks, immediately before sending, that a queued creator email is still appropriate. */
async function cancellationReason(q: Queryable, msg: MessageRow): Promise<string | null> {
  if (msg.audience !== "CREATOR") return null;
  if (await isSuppressed(q, msg.to_addr)) return "creator opted out";
  if (!msg.invitation_id) return null;
  const inv = await loadInvitation(q, msg.invitation_id);
  if (!inv) return "invitation missing";
  const run = await loadRun(q, inv.run_id);
  if (NEEDS_OPEN.has(msg.kind)) {
    if (isTerminal(inv.state)) return `invitation already ${inv.state}`;
    if (run?.status === "COMPLETE") return "report already finalized";
  }
  if (msg.kind === "OPENING" && inv.state !== "QUEUED") return `invitation is ${inv.state}`;
  if (msg.kind === "REMINDER" && (inv.state !== "AWAITING_FIRST_REPLY" || inv.creator_replied)) return "creator already replied";
  if (msg.offer_paise != null && msg.offer_paise > inv.max_fee_paise) return "offer above the approved maximum";
  if (msg.kind === "AGREEMENT" && inv.state !== "CONFIRMED") return "invitation is not confirmed";
  return null;
}

export async function dispatchOutbox(ctx: Ctx, limit = 25): Promise<DispatchReport> {
  const report: DispatchReport = { sent: 0, failed: 0, retrying: 0, cancelled: 0, unknown: 0 };
  const runsToCheck = new Set<string>();
  for (let round = 0; round < 4; round++) {
    const batch = await claim(ctx, limit);
    if (!batch.length) break;
    for (const msg of batch) {
      const now = ctx.clock.now();
      const reason = await cancellationReason(ctx.db, msg);
      if (reason) {
        await ctx.db.query("update messages set status = 'CANCELLED', last_error = $2, locked_until = null where id = $1", [msg.id, reason]);
        if (msg.invitation_id) await logEvent(ctx.db, now, msg.run_id, msg.invitation_id, "SEND_CANCELLED", `${msg.kind} not sent: ${reason}`);
        report.cancelled++;
        continue;
      }
      const allowed = ctx.config.allowedRecipients;
      let result: Awaited<ReturnType<typeof ctx.transport.send>>;
      if (allowed && !allowed.includes(msg.to_addr.toLowerCase())) {
        result = { ok: false, kind: "permanent", error: "recipient is not in EMAIL_ALLOWED_RECIPIENTS (live-test safety list)" };
      } else {
        // Mailbox transports (Gmail) send as the connected account and receive replies in its inbox,
        // continuing the invitation's provider thread when one exists.
        const mailboxMode = Boolean(ctx.transport.mailbox);
        const threadRef = mailboxMode && msg.invitation_id
          ? ((await ctx.db.query<{ thread_ref: string | null }>("select thread_ref from invitations where id = $1", [msg.invitation_id])).rows[0]?.thread_ref ?? null)
          : null;
        result = await ctx.transport.send({
          idempotencyKey: `glowleaf-${msg.id}`,
          from: mailboxMode ? ctx.config.mailFrom : msg.from_addr,
          to: msg.to_addr,
          replyTo: mailboxMode ? undefined : (msg.reply_to ?? undefined),
          threadRef,
          subject: msg.subject,
          text: msg.body_text,
          headers: {
            ...(msg.in_reply_to ? { "In-Reply-To": msg.in_reply_to } : {}),
            ...(msg.references_hdr ? { References: msg.references_hdr } : {}),
          },
        });
      }
      const after = ctx.clock.now();
      if (result.ok) {
        await ctx.db.tx(async (q) => {
          await q.query(
            "update messages set status = 'SENT', provider_id = $2, sent_at = $3, last_error = null, locked_until = null, thread_ref = coalesce($4, thread_ref), rfc_message_id = coalesce($5, rfc_message_id) where id = $1",
            [msg.id, result.providerId, after, result.threadRef ?? null, result.rfcMessageId ?? null],
          );
          if (result.threadRef && msg.invitation_id && msg.audience === "CREATOR") {
            await q.query("update invitations set thread_ref = coalesce(thread_ref, $2) where id = $1", [msg.invitation_id, result.threadRef]);
          }
          if (msg.kind === "OPENING" && msg.invitation_id) {
            await q.query(
              "update invitations set state = 'AWAITING_FIRST_REPLY', last_action = 'Opening email sent; waiting for a reply', updated_at = $2, version = version + 1 where id = $1 and state = 'QUEUED'",
              [msg.invitation_id, after],
            );
          }
          if (msg.invitation_id) await logEvent(q, after, msg.run_id, msg.invitation_id, "SENT", `${msg.kind} accepted by ${ctx.transport.name} (${result.providerId})`);
          else if (msg.run_id) await logEvent(q, after, msg.run_id, null, "SENT", `${msg.kind} to ${msg.to_addr} accepted by ${ctx.transport.name} (${result.providerId})`);
        });
        report.sent++;
        continue;
      }
      const exhausted = msg.attempts >= ctx.config.maxSendAttempts;
      if (result.kind !== "permanent" && !exhausted) {
        const next = addMinutes(after, BACKOFF_MIN[Math.min(msg.attempts - 1, BACKOFF_MIN.length - 1)]);
        await ctx.db.query("update messages set status = 'QUEUED', next_attempt_at = $2, last_error = $3, locked_until = null where id = $1", [
          msg.id, next, `${result.kind}: ${result.error}`,
        ]);
        if (msg.invitation_id) await logEvent(ctx.db, after, msg.run_id, msg.invitation_id, "SEND_RETRY", `${msg.kind} attempt ${msg.attempts} ${result.kind}: ${result.error}; retrying`);
        report.retrying++;
        continue;
      }
      const finalStatus = result.kind === "uncertain" ? "UNKNOWN" : "FAILED";
      await ctx.db.query("update messages set status = $2, last_error = $3, locked_until = null where id = $1", [msg.id, finalStatus, `${result.kind}: ${result.error}`]);
      if (finalStatus === "UNKNOWN") report.unknown++;
      else report.failed++;
      const problem = `${msg.kind} ${finalStatus === "UNKNOWN" ? "delivery state unknown" : "failed"} after ${msg.attempts} attempt(s): ${result.error}`;
      const run = await handleDeliveryProblem(ctx, msg, problem);
      if (run) runsToCheck.add(run);
    }
  }
  for (const r of runsToCheck) await finalizeRun(ctx, r);
  return report;
}

/**
 * A creator email that could not be delivered leaves no truthful commercial
 * outcome: the invitation is escalated to its manager as an operational exception.
 */
export async function handleDeliveryProblem(ctx: Ctx, msg: MessageRow, problem: string): Promise<string | null> {
  if (msg.audience !== "CREATOR" || !msg.invitation_id) {
    if (msg.run_id) await logEvent(ctx.db, ctx.clock.now(), msg.run_id, null, "DELIVERY_PROBLEM", `${msg.kind} to ${msg.to_addr}: ${problem}`);
    return null;
  }
  const now = ctx.clock.now();
  return ctx.db.tx(async (q) => {
    const inv = await loadInvitation(q, msg.invitation_id!, true);
    if (!inv) return null;
    await q.query("update invitations set delivery_problem = $2, updated_at = $3 where id = $1", [inv.id, problem.slice(0, 500), now]);
    const run = await loadRun(q, inv.run_id);
    if (isTerminal(inv.state) || run?.status === "COMPLETE") {
      await logEvent(q, now, inv.run_id, inv.id, "DELIVERY_PROBLEM", `${problem} (outcome ${inv.state} unchanged)`);
      return null;
    }
    await q.query(
      "update invitations set state = 'ESCALATED', final_reason = $2, closed_at = $3, last_action = $4, updated_at = $3, version = version + 1 where id = $1",
      [inv.id, `delivery problem: ${problem}`.slice(0, 500), now, "Escalated: email could not be delivered"],
    );
    await cancelPendingReminder(q, inv.id, now, "delivery problem");
    const r = renderDeliveryEscalation(briefOf(inv), inv.creator_id, inv.creator_email, problem, await managerReviewUrl(q, ctx, inv.run_id, inv.manager_email));
    await queueMessage(q, ctx, { runId: inv.run_id, invitationId: inv.id, kind: "ESCALATION", audience: "MANAGER", dedupeKey: `delivery:${inv.id}`, to: inv.manager_email, subject: r.subject, body: r.body }, now);
    await logEvent(q, now, inv.run_id, inv.id, "ESCALATED", `Operational exception: ${problem}`);
    return inv.run_id;
  });
}

/** Provider delivery events (delivered, bounced, complained) for messages we sent. */
export async function applyDeliveryEvent(ctx: Ctx, providerId: string, type: "delivered" | "bounced" | "complained" | "failed" | "delayed", detail: string): Promise<string> {
  const r = await ctx.db.query("select * from messages where provider_id = $1 and direction = 'OUT'", [providerId]);
  if (!r.rows[0]) return "unknown message";
  const msg = mapMessage(r.rows[0]);
  const now = ctx.clock.now();
  if (type === "delivered") {
    await ctx.db.query("update messages set status = 'DELIVERED', delivered_at = $2 where id = $1 and status in ('SENT','DELIVERED')", [msg.id, now]);
    return "delivered";
  }
  if (type === "delayed") {
    if (msg.invitation_id) await logEvent(ctx.db, now, msg.run_id, msg.invitation_id, "DELIVERY_DELAYED", detail);
    return "delayed";
  }
  if (type === "complained") {
    const { applyOptOut } = await import("./inbound");
    const runs = await ctx.db.tx((q) => applyOptOut(q, ctx, msg.to_addr, null, now));
    for (const run of runs) await finalizeRun(ctx, run);
    return "complaint treated as opt-out";
  }
  await ctx.db.query("update messages set status = 'BOUNCED', last_error = $2 where id = $1", [msg.id, detail.slice(0, 500)]);
  const run = await handleDeliveryProblem(ctx, msg, `${msg.kind} ${type}: ${detail}`);
  if (run) await finalizeRun(ctx, run);
  return type;
}
