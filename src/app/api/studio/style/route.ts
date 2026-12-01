import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import { saveStyle } from "@/server/service/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Saves a new version of the creator-email wording; every email queued afterwards uses it. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send the wording as JSON." }, { status: 400, headers: HEADERS });
  const ctx = await getCtx();
  const r = await saveStyle(ctx, body as { settings: unknown; note?: unknown; feedbackIds?: unknown });
  if (!r.ok) return NextResponse.json({ error: "Some wording needs a change.", issues: r.issues }, { status: 422, headers: HEADERS });
  return NextResponse.json({ version: r.version }, { status: 201, headers: HEADERS });
}
