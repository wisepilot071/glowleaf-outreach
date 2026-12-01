import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import { setFeedbackStatus } from "@/server/service/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Dismiss a feedback note, or reopen it. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const n = Number(id);
  const body = (await req.json().catch(() => ({}))) as { status?: string };
  if (!Number.isInteger(n) || n <= 0 || (body.status !== "DISMISSED" && body.status !== "OPEN")) {
    return NextResponse.json({ error: "Unknown feedback or status." }, { status: 400, headers: HEADERS });
  }
  const ctx = await getCtx();
  const ok = await setFeedbackStatus(ctx, n, body.status);
  return NextResponse.json(ok ? { ok: true } : { error: "Feedback not found." }, { status: ok ? 200 : 404, headers: HEADERS });
}
