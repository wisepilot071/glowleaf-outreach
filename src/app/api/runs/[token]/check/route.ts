import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import { pollMailbox } from "@/server/service/mailbox";
import { processDue } from "@/server/service/scheduler";
import { getRunView } from "@/server/service/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_GAP_MS = 20_000;

/**
 * "Check for replies now": reads the inbox immediately (instead of waiting for the
 * five-minute check) and runs one worker pass, so replies are answered right away.
 * Only reachable with a run link; at most one manual check every 20 seconds.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await getCtx();
  const before = await getRunView(ctx, token);
  if (!before) return NextResponse.json({ error: "No campaign run at this link." }, { status: 404 });

  const now = ctx.clock.now();
  const gate = await ctx.db.query<{ value: string }>(
    `insert into app_settings (key, value) values ('manual_check_last', $1)
     on conflict (key) do update set value = excluded.value
     where app_settings.value::timestamptz < $2::timestamptz
     returning value`,
    [now.toISOString(), new Date(now.getTime() - MIN_GAP_MS).toISOString()],
  );
  if (!gate.rows.length) {
    return NextResponse.json({ error: "A check just ran. Try again in a few seconds." }, { status: 429, headers: { "Retry-After": "20" } });
  }

  const mailbox = await pollMailbox(ctx, { force: true });
  const tick = await processDue(ctx);
  const after = await getRunView(ctx, token);
  const changed = after
    ? after.invitations.filter((i) => before.invitations.find((b) => b.inviteId === i.inviteId)?.version !== i.version).map((i) => i.inviteId)
    : [];
  return NextResponse.json(
    {
      checkedAt: now.toISOString(),
      mode: ctx.transport.name,
      newReplies: mailbox.ingested,
      bounces: mailbox.bounces,
      sent: tick.dispatch.sent,
      changed,
      error: mailbox.error ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
