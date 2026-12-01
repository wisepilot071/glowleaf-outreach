import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import { listRuns } from "@/server/service/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Campaign history for the home page. */
export async function GET() {
  const ctx = await getCtx();
  return NextResponse.json({ runs: await listRuns(ctx, 30) }, { headers: HEADERS });
}
