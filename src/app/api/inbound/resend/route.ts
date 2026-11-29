import { NextResponse } from "next/server";
import { background } from "@/server/background";
import { Webhook } from "svix";
import { ResendTransport } from "@/server/mail/resend";
import { getCtx } from "@/server/runtime";
import { receiveInbound } from "@/server/service/inbound";
import { applyDeliveryEvent } from "@/server/service/outbox";
import { processDue } from "@/server/service/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ResendEvent {
  type: string;
  created_at?: string;
  data: { email_id?: string; bounce?: { message?: string; type?: string }; [k: string]: unknown };
}

/**
 * Resend webhook: email.received (creator replies) and delivery events for
 * messages we sent. Every request must carry a valid Svix signature.
 */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const apiKey = process.env.RESEND_API_KEY;
  if (!secret || !apiKey) return NextResponse.json({ error: "inbound email is not configured" }, { status: 503 });

  const raw = await req.text();
  let event: ResendEvent;
  try {
    // Throws unless the signature and timestamp are valid; the body is parsed only afterwards.
    new Webhook(secret).verify(raw, {
      "svix-id": req.headers.get("svix-id") ?? "",
      "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
      "svix-signature": req.headers.get("svix-signature") ?? "",
    });
    event = JSON.parse(raw) as ResendEvent;
    if (!event || typeof event.type !== "string" || typeof event.data !== "object") throw new Error("malformed event");
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  const ctx = await getCtx();
  const eventId = req.headers.get("svix-id") ?? "";
  const seen = await ctx.db.query("insert into provider_events (event_id, type, received_at) values ($1,$2,$3) on conflict do nothing returning event_id", [
    eventId, event.type, ctx.clock.now(),
  ]);
  if (!seen.rows.length) return NextResponse.json({ ok: true, duplicate: true });

  try {
    const emailId = event.data.email_id;
    if (event.type === "email.received" && emailId) {
      const email = await new ResendTransport(apiKey).fetchReceived(emailId);
      const res = await receiveInbound(ctx, email);
      background(async () => processDue(await getCtx()));
      return NextResponse.json({ ok: true, result: res.status });
    }
    const map: Record<string, "delivered" | "bounced" | "complained" | "failed" | "delayed"> = {
      "email.delivered": "delivered",
      "email.bounced": "bounced",
      "email.complained": "complained",
      "email.failed": "failed",
      "email.delivery_delayed": "delayed",
    };
    if (map[event.type] && emailId) {
      const detail = event.data.bounce?.message ?? event.type;
      const res = await applyDeliveryEvent(ctx, emailId, map[event.type], String(detail));
      background(async () => processDue(await getCtx()));
      return NextResponse.json({ ok: true, result: res });
    }
    return NextResponse.json({ ok: true, ignored: event.type });
  } catch (e) {
    // Let the provider retry: forget the event id so the retry is processed.
    await ctx.db.query("delete from provider_events where event_id = $1", [eventId]);
    console.error("inbound webhook failed", e);
    return NextResponse.json({ error: "processing failed; will retry" }, { status: 500 });
  }
}
