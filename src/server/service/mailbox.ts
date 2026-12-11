import type { Ctx } from "./context";
import { receiveInbound } from "./inbound";
import { applyDeliveryEvent } from "./outbox";
import { logEvent } from "./store";

export interface PollReport {
  /** "skipped" when the check interval (default 5 min) has not elapsed and nothing time-based is due. */
  ran: boolean;
  reason: "manual" | "interval" | "timeout-due" | "first" | "skipped" | "no-mailbox";
  checkedAt: string | null;
  listed: number;
  ingested: number;
  bounces: number;
  ignored: number;
  error?: string;
}

const BOUNCE_SENDER = /^(?:mailer-daemon|postmaster)@/i;

const LAST_POLL_KEY = "mailbox_last_poll";

export async function lastMailboxCheck(ctx: Ctx): Promise<Date | null> {
  const r = await ctx.db.query<{ value: string }>("select value from app_settings where key = $1", [LAST_POLL_KEY]);
  return r.rows[0] ? new Date(r.rows[0].value) : null;
}

/**
 * Decides whether the inbox should be read now: on a manual request, when the
 * interval (default 5 min) has elapsed, or when a reminder/cutoff is due, so a
 * timeout is never applied to a creator whose reply is waiting unread.
 */
async function shouldPoll(ctx: Ctx, force: boolean): Promise<PollReport["reason"]> {
  if (force) return "manual";
  const last = await lastMailboxCheck(ctx);
  if (!last) return "first";
  const now = ctx.clock.now();
  if (now.getTime() - last.getTime() >= ctx.config.mailboxPollIntervalMin * 60_000) return "interval";
  const due = await ctx.db.query("select 1 from scheduled_actions where status = 'PENDING' and due_at <= $1 limit 1", [now]);
  return due.rows.length ? "timeout-due" : "skipped";
}

/**
 * Reads new inbox mail for providers without webhooks (Gmail). Privacy rule:
 * only messages in a known invitation thread or from an address on a roster are
 * fetched and stored; everything else in the mailbox is skipped after a metadata
 * look and only its id is remembered.
 */
export async function pollMailbox(ctx: Ctx, opts: { force?: boolean } = {}): Promise<PollReport> {
  const mb = ctx.transport.mailbox;
  const report: PollReport = { ran: false, reason: "no-mailbox", checkedAt: null, listed: 0, ingested: 0, bounces: 0, ignored: 0 };
  if (!mb) return report;
  report.reason = await shouldPoll(ctx, Boolean(opts.force));
  if (report.reason === "skipped") return report;
  report.ran = true;
  const now = ctx.clock.now();
  report.checkedAt = now.toISOString();
  await ctx.db.query("insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [LAST_POLL_KEY, now.toISOString()]);
  try {
    const ids = await mb.listInboxIds();
    report.listed = ids.length;
    if (!ids.length) {
      await ctx.db.query("update mail_accounts set last_poll_at = $1, last_error = null where id = 'gmail' and status = 'connected'", [now]);
      return report;
    }
    const seen = new Set(
      (await ctx.db.query<{ provider_msg_id: string }>("select provider_msg_id from mail_poll_seen where provider_msg_id = any($1::text[])", [ids])).rows.map((r) => r.provider_msg_id),
    );
    // Our own sends can land in the inbox (e.g. when the creator or manager is the mailbox owner): skip them by provider id.
    const ours = (await ctx.db.query<{ provider_id: string }>("select provider_id from messages where direction = 'OUT' and provider_id = any($1::text[])", [ids])).rows;
    for (const r of ours) seen.add(r.provider_id);
    // Oldest first so a conversation is processed in order.
    for (const id of ids.filter((x) => !seen.has(x)).reverse()) {
      const meta = await mb.getMeta(id);
      // A copy that only sits in Sent was written from this mailbox and never received: not a reply.
      // (A note to one's own plus address is both SENT and INBOX, and is read.)
      const labels = meta.labels ?? [];
      if (labels.includes("SENT") && !labels.some((l) => l === "INBOX" || l === "SPAM" || l === "TRASH")) {
        report.ignored++;
        await ctx.db.query("insert into mail_poll_seen (provider_msg_id, seen_at) values ($1, $2) on conflict do nothing", [id, now]);
        continue;
      }
      const thread = meta.threadRef
        ? (await ctx.db.query<{ id: string; run_id: string; creator_email: string }>("select id, run_id, creator_email from invitations where thread_ref = $1", [meta.threadRef])).rows
        : [];
      if (BOUNCE_SENDER.test(meta.from)) {
        if (thread.length) {
          const last = await ctx.db.query<{ provider_id: string }>(
            "select provider_id from messages where invitation_id = $1 and direction = 'OUT' and audience = 'CREATOR' and status in ('SENT','DELIVERED') order by seq desc limit 1",
            [thread[0].id],
          );
          if (last.rows[0]) {
            await applyDeliveryEvent(ctx, last.rows[0].provider_id, "bounced", `Gmail delivery failure notice: ${meta.subject}`.slice(0, 300));
            report.bounces++;
          }
        } else report.ignored++;
      } else {
        // Same mailbox ignoring a "+tag": owner@x replying for a roster address owner+c4@x.
        const knownSender =
          (
            await ctx.db.query(
              "select 1 from invitations where lower(regexp_replace(creator_email, '\\+[^@]*@', '@')) = lower(regexp_replace($1, '\\+[^@]*@', '@')) limit 1",
              [meta.from],
            )
          ).rows.length > 0;
        if (thread.length || knownSender) {
          const full = await mb.getFull(id);
          await receiveInbound(ctx, full);
          report.ingested++;
        } else report.ignored++;
      }
      await ctx.db.query("insert into mail_poll_seen (provider_msg_id, seen_at) values ($1, $2) on conflict do nothing", [id, now]);
    }
    await ctx.db.query("update mail_accounts set last_poll_at = $1, last_error = null where id = 'gmail' and status = 'connected'", [now]);
  } catch (e) {
    report.error = (e as Error).message.slice(0, 300);
    await ctx.db.query("update mail_accounts set last_error = $1 where id = 'gmail'", [`poll failed: ${report.error}`]).catch(() => undefined);
    await logEvent(ctx.db, now, null, null, "MAILBOX_POLL_FAILED", report.error).catch(() => undefined);
  }
  return report;
}
