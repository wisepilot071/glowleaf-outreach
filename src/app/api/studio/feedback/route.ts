import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import { addFeedback } from "@/server/service/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Feedback or a correction on a sent email (or on an email type), for the next version of the wording. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send the feedback as JSON." }, { status: 400, headers: HEADERS });
  const ctx = await getCtx();
  const r = await addFeedback(ctx, body as { messageId?: unknown; emailKind?: unknown; feedback?: unknown });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 422, headers: HEADERS });
  return NextResponse.json({ id: r.id }, { status: 201, headers: HEADERS });
}
