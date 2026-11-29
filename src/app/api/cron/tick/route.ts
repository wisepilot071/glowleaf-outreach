import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import type { Ctx } from "@/server/service/context";
import { processDue } from "@/server/service/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function same(a: string, b: string): boolean {
  return a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const g = globalThis as unknown as { __glowleafTickToken?: { value: string | null; at: number } };

/** Token kept in the database for the every-minute scheduler (cached briefly per instance). */
async function schedulerToken(ctx: Ctx): Promise<string | null> {
  const c = g.__glowleafTickToken;
  if (c && Date.now() - c.at < 60_000) return c.value;
  const r = await ctx.db.query<{ value: string }>("select value from app_settings where key = 'scheduler_token'");
  const value = r.rows[0]?.value && r.rows[0].value.length >= 32 ? r.rows[0].value : null;
  g.__glowleafTickToken = { value, at: Date.now() };
  return value;
}

/**
 * Background worker pass. Called every minute by the Neon scheduler function
 * (bearer = database scheduler token) and daily by Vercel Cron (bearer = CRON_SECRET).
 */
async function handle(req: Request) {
  const got = req.headers.get("authorization") ?? "";
  const ctx = await getCtx();
  const cron = process.env.CRON_SECRET;
  let ok = Boolean(cron && cron.length >= 16 && same(got, `Bearer ${cron}`));
  if (!ok) {
    const tok = await schedulerToken(ctx);
    ok = Boolean(tok && same(got, `Bearer ${tok}`));
  }
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const report = await processDue(ctx);
  return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
