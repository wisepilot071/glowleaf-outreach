import { NextResponse } from "next/server";
import { getCtx } from "@/server/runtime";
import { MAX_UPLOAD_PARTS, storeUploadPart } from "@/server/service/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

const MAX_PART_BYTES = 3.5 * 1024 * 1024;

/** One part of a large roster upload (Vercel limits a request body to about 4.5 MB). */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Send the part as a file upload." }, { status: 400, headers: HEADERS });
  }
  const key = String(form.get("uploadKey") ?? "");
  const index = Number(form.get("index"));
  const count = Number(form.get("count"));
  const part = form.get("part");
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(key)) return NextResponse.json({ error: "Missing upload key; reload the page." }, { status: 400, headers: HEADERS });
  if (!Number.isInteger(count) || count < 1 || count > MAX_UPLOAD_PARTS || !Number.isInteger(index) || index < 0 || index >= count) {
    return NextResponse.json({ error: "Invalid part number." }, { status: 400, headers: HEADERS });
  }
  if (!(part instanceof Blob) || part.size === 0 || part.size > MAX_PART_BYTES) return NextResponse.json({ error: "Invalid part size." }, { status: 413, headers: HEADERS });
  const ctx = await getCtx();
  await storeUploadPart(ctx, key, index, count, Buffer.from(await part.arrayBuffer()));
  return NextResponse.json({ ok: true }, { headers: HEADERS });
}
