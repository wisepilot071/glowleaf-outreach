import { NextResponse } from "next/server";
import { getCtx, testControlsEnabled } from "@/server/runtime";
import { processDue } from "@/server/service/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Local test mode only: move the application clock forward, then run due work. */
export async function POST(req: Request) {
  if (!testControlsEnabled()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { advanceMinutes?: number; reset?: boolean } | null;
  const ctx0 = await getCtx();
  const cur = Number((await ctx0.db.query<{ value: string }>("select value from app_settings where key = 'clock_offset_ms'")).rows[0]?.value ?? 0);
  const minutes = Math.max(0, Math.min(24 * 60, Number(body?.advanceMinutes ?? 0)));
  const next = body?.reset ? 0 : cur + minutes * 60_000;
  await ctx0.db.query("insert into app_settings (key, value) values ('clock_offset_ms', $1) on conflict (key) do update set value = excluded.value", [String(next)]);
  const ctx = await getCtx();
  const tick = await processDue(ctx);
  return NextResponse.json({ now: ctx.clock.now().toISOString(), offsetMinutes: next / 60_000, tick });
}
