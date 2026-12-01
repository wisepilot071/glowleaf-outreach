import { NextResponse } from "next/server";
import { background } from "@/server/background";
import { getCtx } from "@/server/runtime";
import { dispatchOutbox } from "@/server/service/outbox";
import { processDue } from "@/server/service/scheduler";
import { assembleUpload, MAX_UPLOAD_BYTES } from "@/server/service/studio";
import { submitRoster } from "@/server/service/upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;


export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ kind: "error", message: "Send the roster as a file upload." }, { status: 400 });
  }
  const file = form.get("file");
  const uploadKey = String(form.get("uploadKey") ?? "");
  const submissionKey = String(form.get("submissionKey") ?? "");
  const confirmNew = form.get("confirmNew") === "1";
  // Large files arrive first in parts (see /api/upload/part); small ones directly.
  const fileName = file instanceof File ? file.name : String(form.get("fileName") ?? "");
  if (!(file instanceof File) && !uploadKey) return NextResponse.json({ kind: "error", message: "Choose an .xlsx roster to upload." }, { status: 400 });
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(submissionKey)) return NextResponse.json({ kind: "error", message: "Missing submission key; reload the page." }, { status: 400 });
  if (uploadKey && !/^[A-Za-z0-9_-]{16,80}$/.test(uploadKey)) return NextResponse.json({ kind: "error", message: "Missing upload key; reload the page." }, { status: 400 });
  if (file instanceof File && file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ kind: "error", message: "That file is larger than 10 MB. Upload the roster workbook only." }, { status: 413 });
  if (!/\.xlsx$/i.test(fileName)) {
    return NextResponse.json({ kind: "error", message: "Only Excel .xlsx files are accepted. In Excel use File → Save As → Excel Workbook (.xlsx)." }, { status: 415 });
  }

  const ctx = await getCtx();
  let buffer: Buffer;
  if (file instanceof File) buffer = Buffer.from(await file.arrayBuffer());
  else {
    const joined = await assembleUpload(ctx, uploadKey);
    if (!joined.ok) return NextResponse.json({ kind: "error", message: joined.error }, { status: joined.error.includes("10 MB") ? 413 : 400 });
    buffer = joined.buffer;
  }
  const out = await submitRoster(ctx, { buffer, fileName: fileName.slice(0, 200), submissionKey, confirmNew });

  if (out.kind === "created" || out.kind === "existing") {
    background(async () => processDue(await getCtx()));
    return NextResponse.json({ kind: out.kind, runToken: out.accessToken }, { status: out.kind === "created" ? 201 : 200 });
  }
  if (out.kind === "recent_duplicate") {
    return NextResponse.json({ kind: out.kind, runToken: out.accessToken, receivedAt: out.receivedAt.toISOString() }, { status: 409 });
  }
  if (out.notified.length) {
    background(async () => dispatchOutbox(await getCtx()));
  }
  return NextResponse.json(
    { kind: "invalid", errors: out.errors.map(({ sheet, row, field, message, correction, text }) => ({ sheet, row, field, message, correction, text })), notified: out.notified },
    { status: 422 },
  );
}
