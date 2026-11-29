import { renderSummary } from "../engine/render";
import { isTerminal, type Outcome } from "../engine/types";
import type { Ctx } from "./context";
import { loadRun, logEvent, mapInvitation, queueMessage } from "./store";

/**
 * When every invitation in a run has an outcome, queue exactly one summary per
 * responsible manager and mark the run complete. Safe to call concurrently:
 * the run row is locked and the summary send key is unique.
 */
export async function finalizeRun(ctx: Ctx, runId: string): Promise<boolean> {
  const now = ctx.clock.now();
  return ctx.db.tx(async (q) => {
    const run = await loadRun(q, runId, true);
    if (!run || run.status !== "ACTIVE") return false;
    const invs = (await q.query("select * from invitations where run_id = $1 order by position", [runId])).rows.map(mapInvitation);
    if (invs.some((i) => !isTerminal(i.state))) return false;

    const managers = [...new Set(invs.map((i) => i.manager_email))];
    for (const manager of managers) {
      const mine = invs.filter((i) => i.manager_email === manager);
      const r = renderSummary(mine.map((i) => ({ inviteId: i.invite_id, outcome: i.state as Outcome, acceptedFee: i.accepted_fee_paise })));
      await queueMessage(q, ctx, { runId, invitationId: null, kind: "SUMMARY", audience: "MANAGER", dedupeKey: `summary:${runId}:${manager}`, to: manager, subject: r.subject, body: r.body }, now);
    }
    await q.query("update runs set status = 'COMPLETE', completed_at = $2 where id = $1", [runId, now]);
    await q.query("update scheduled_actions set status = 'CANCELLED', done_at = $2, note = 'run complete' where run_id = $1 and status = 'PENDING'", [runId, now]);
    await logEvent(q, now, runId, null, "SUMMARY_QUEUED", `All ${invs.length} invitation(s) accounted for; summary queued for ${managers.length} manager(s)`);
    return true;
  });
}

export async function finalizeReadyRuns(ctx: Ctx): Promise<number> {
  const r = await ctx.db.query<{ id: string }>(
    `select r.id from runs r where r.status = 'ACTIVE' and not exists (
       select 1 from invitations i where i.run_id = r.id and i.state not in ('CONFIRMED','DECLINED','NO_RESPONSE','ESCALATED'))`,
  );
  let n = 0;
  for (const row of r.rows) if (await finalizeRun(ctx, row.id)) n++;
  return n;
}
