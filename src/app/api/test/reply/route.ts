import { NextResponse } from "next/server";
import { getCtx, testControlsEnabled } from "@/server/runtime";
import { processDue } from "@/server/service/scheduler";
import { injectReply } from "@/server/service/testkit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Local test mode only: deliver a simulated creator email through the real inbound path. */
export async function POST(req: Request) {
  if (!testControlsEnabled()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { runToken?: string; inviteId?: string; text?: string; from?: string; subject?: string } | null;
  if (!body?.runToken || !body.inviteId || !body.text) return NextResponse.json({ error: "runToken, inviteId and text are required" }, { status: 400 });
  const ctx = await getCtx();
  try {
    const res = await injectReply(ctx, { runToken: body.runToken, inviteId: body.inviteId, text: body.text.slice(0, 5000), from: body.from || undefined, subject: body.subject || undefined });
    const tick = await processDue(ctx);
    return NextResponse.json({ result: res, tick });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
