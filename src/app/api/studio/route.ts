import { NextResponse } from "next/server";
import { DEFAULT_STYLE } from "@/server/engine/style";
import { getCtx } from "@/server/runtime";
import { currentStyle, listFeedback, listSentEmails, listStyleVersions } from "@/server/service/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Everything the Writing studio shows: current wording, versions, feedback and sent emails. */
export async function GET(req: Request) {
  const ctx = await getCtx();
  const kind = new URL(req.url).searchParams.get("kind");
  const [style, versions, feedback, emails] = await Promise.all([
    currentStyle(ctx.db, ctx),
    listStyleVersions(ctx),
    listFeedback(ctx),
    listSentEmails(ctx, { kind, limit: 60 }),
  ]);
  return NextResponse.json(
    {
      style: { version: style.version, settings: style.sig.style ?? {}, brandName: style.sig.brandName, defaultSignOff: ctx.config.signature.signOff, defaults: DEFAULT_STYLE },
      versions,
      feedback,
      emails,
    },
    { headers: HEADERS },
  );
}
