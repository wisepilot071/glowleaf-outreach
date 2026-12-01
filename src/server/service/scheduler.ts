import { renderDeliveryEscalation, renderReminder } from "../engine/render";
import { isTerminal } from "../engine/types";
import type { Ctx } from "./context";
import { finalizeReadyRuns, finalizeRun } from "./finalize";
import { processPendingInbound } from "./inbound";
import { pollMailbox, type PollReport } from "./mailbox";
import { dispatchOutbox, type DispatchReport } from "./outbox";
import { briefOf, isSuppressed, loadInvitation, logEvent, managerReviewUrl, mapInvitation, queueMessage, replyAddress, threadHeaders } from "./store";
import { currentStyle } from "./studio";

export interface TickReport {
  at: string;
  mailbox: PollReport;
  inboundRetried: number;
  reminders: number;
  cutoffs: number;
  finalized: number;
  dispatch: DispatchReport;
}

/**
 * One pass of background work. Idempotent and safe to run concurrently;
 * triggered every minute by the external scheduler and after uploads/inbound mail.
 * Timely replies already stored are processed before any timeout is applied.
 */
export async function processDue(ctx: Ctx): Promise<TickReport> {
  const mailbox = await pollMailbox(ctx); // replies for mailbox transports (Gmail); no-op otherwise
  const inboundRetried = await processPendingInbound(ctx);
  const reminders = await runDueReminders(ctx);
  const cutoffs = await runDueCutoffs(ctx);
  let finalized = await finalizeReadyRuns(ctx);
  const dispatch = await dispatchOutbox(ctx);
  finalized += await finalizeReadyRuns(ctx);
  const second = await dispatchOutbox(ctx);
  return {
    at: ctx.clock.now().toISOString(),
    mailbox,
    inboundRetried,
    reminders,
    cutoffs,
    finalized,
    dispatch: {
      sent: dispatch.sent + second.sent,
      failed: dispatch.failed + second.failed,
      retrying: dispatch.retrying + second.retrying,
      cancelled: dispatch.cancelled + second.cancelled,
      unknown: dispatch.unknown + second.unknown,
    },
  };
}

export async function runDueReminders(ctx: Ctx): Promise<number> {
  const now = ctx.clock.now();
  const due = await ctx.db.query<{ id: string; invitation_id: string }>(
    "select id, invitation_id from scheduled_actions where kind = 'REMINDER' and status = 'PENDING' and due_at <= $1 order by due_at limit 200",
    [now],
  );
  let queued = 0;
  for (const a of due.rows) {
    const did = await ctx.db.tx(async (q) => {
      const act = await q.query("select status from scheduled_actions where id = $1 for update", [a.id]);
      if (act.rows[0]?.status !== "PENDING") return false;
      const inv = await loadInvitation(q, a.invitation_id, true);
      const skip = async (note: string) => {
        await q.query("update scheduled_actions set status = 'DONE', done_at = $2, note = $3 where id = $1", [a.id, now, note]);
        return false;
      };
      if (!inv) return skip("invitation missing");
      if (isTerminal(inv.state)) return skip(`invitation ${inv.state}`);
      if (inv.state !== "AWAITING_FIRST_REPLY") return skip(inv.state === "QUEUED" ? "opening email not yet sent" : "creator already engaged");
      if (inv.creator_replied || inv.reminder_used) return skip("creator replied or reminder already used");
      if (await isSuppressed(q, inv.creator_email)) return skip("creator opted out");
      const fee = inv.current_offer_paise ?? inv.standard_fee_paise;
      const style = await currentStyle(q, ctx);
      const r = renderReminder(briefOf(inv), fee, style.sig);
      const thread = await threadHeaders(q, inv.id);
      await queueMessage(
        q,
        ctx,
        {
          runId: inv.run_id,
          invitationId: inv.id,
          kind: "REMINDER",
          audience: "CREATOR",
          dedupeKey: `reminder:${inv.id}`,
          to: inv.creator_email,
          replyTo: replyAddress(ctx, inv),
          subject: r.subject,
          body: r.body,
          inReplyTo: thread.inReplyTo,
          references: thread.references,
          offerPaise: fee,
          capPaise: inv.max_fee_paise,
          styleVersion: style.version,
        },
        now,
      );
      await q.query("update invitations set reminder_used = true, last_action = 'Reminder queued (no reply yet)', updated_at = $2, version = version + 1 where id = $1", [inv.id, now]);
      await q.query("update scheduled_actions set status = 'DONE', done_at = $2, note = 'reminder queued' where id = $1", [a.id, now]);
      await logEvent(q, now, inv.run_id, inv.id, "REMINDER_QUEUED", "No reply to the invitation; the single reminder was queued");
      return true;
    });
    if (did) queued++;
  }
  return queued;
}

export async function runDueCutoffs(ctx: Ctx): Promise<number> {
  const now = ctx.clock.now();
  const due = await ctx.db.query<{ id: string; run_id: string }>(
    "select id, run_id from scheduled_actions where kind = 'CUTOFF' and status = 'PENDING' and due_at <= $1 order by due_at limit 50",
    [now],
  );
  let n = 0;
  for (const a of due.rows) {
    const did = await ctx.db.tx(async (q) => {
      const act = await q.query("select status from scheduled_actions where id = $1 for update", [a.id]);
      if (act.rows[0]?.status !== "PENDING") return false;
      const open = (
        await q.query(
          "select * from invitations where run_id = $1 and state not in ('CONFIRMED','DECLINED','NO_RESPONSE','ESCALATED') order by position for update",
          [a.run_id],
        )
      ).rows.map(mapInvitation);
      for (const inv of open) {
        if (inv.state === "QUEUED") {
          // The opening email was never accepted by the mail provider: no truthful business outcome.
          const problem = "the opening email was never accepted by the mail provider before the reporting cutoff";
          await q.query(
            "update invitations set state = 'ESCALATED', final_reason = $2, delivery_problem = $2, closed_at = $3, last_action = 'Escalated: opening email never sent', updated_at = $3, version = version + 1 where id = $1",
            [inv.id, `delivery problem: ${problem}`, now],
          );
          const r = renderDeliveryEscalation(briefOf(inv), inv.creator_id, inv.creator_email, problem, await managerReviewUrl(q, ctx, inv.run_id, inv.manager_email));
          await queueMessage(q, ctx, { runId: inv.run_id, invitationId: inv.id, kind: "ESCALATION", audience: "MANAGER", dedupeKey: `delivery:${inv.id}`, to: inv.manager_email, subject: r.subject, body: r.body }, now);
          await logEvent(q, now, inv.run_id, inv.id, "ESCALATED", `Operational exception at cutoff: ${problem}`);
          continue;
        }
        const reason = inv.creator_replied ? "no response to follow-up" : "no reply to the invitation or the reminder";
        await q.query(
          "update invitations set state = 'NO_RESPONSE', final_reason = $2, closed_at = $3, last_action = $4, updated_at = $3, version = version + 1 where id = $1",
          [inv.id, reason, now, `Closed at cutoff: ${reason}`],
        );
        await logEvent(q, now, inv.run_id, inv.id, "NO_RESPONSE", reason);
      }
      // Nothing else goes to these creators about this invitation.
      await q.query(
        `update messages set status = 'CANCELLED', last_error = 'closed at reporting cutoff'
         where run_id = $1 and direction = 'OUT' and audience = 'CREATOR' and status = 'QUEUED' and kind in ('OPENING','REMINDER','OFFER','STEP_OFFER','COUNTER_MAX','CLARIFY','ANSWER')`,
        [a.run_id],
      );
      await q.query("update scheduled_actions set status = 'CANCELLED', done_at = $2, note = 'cutoff' where run_id = $1 and kind = 'REMINDER' and status = 'PENDING'", [a.run_id, now]);
      await q.query("update scheduled_actions set status = 'DONE', done_at = $2, note = $3 where id = $1", [a.id, now, `${open.length} open invitation(s) closed`]);
      await logEvent(q, now, a.run_id, null, "CUTOFF", `Reporting cutoff reached; ${open.length} open invitation(s) closed`);
      return true;
    });
    if (did) {
      n++;
      await finalizeRun(ctx, a.run_id);
    }
  }
  return n;
}
