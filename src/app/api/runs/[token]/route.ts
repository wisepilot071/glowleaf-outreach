import { NextResponse } from "next/server";
import { getCtx, testControlsEnabled } from "@/server/runtime";
import { lastMailboxCheck } from "@/server/service/mailbox";
import { getRunView } from "@/server/service/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await getCtx();
  const view = await getRunView(ctx, token);
  if (!view) return NextResponse.json({ error: "No campaign run at this link." }, { status: 404, headers: HEADERS });
  const polled = Boolean(ctx.transport.mailbox);
  const last = polled ? await lastMailboxCheck(ctx) : null;
  return NextResponse.json(
    {
      ...view,
      mailMode: ctx.transport.name,
      testControls: testControlsEnabled(),
      inbox: { polled, lastCheck: last?.toISOString() ?? null, intervalMin: ctx.config.mailboxPollIntervalMin },
    },
    { headers: HEADERS },
  );
}
