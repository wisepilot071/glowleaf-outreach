import { NextResponse } from "next/server";
import { getCtxWithMail } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, minimal: which mail channel is active and whether it is healthy. The address is masked. */
function mask(email: string | null): string | null {
  if (!email) return null;
  const [user, domain] = email.split("@");
  return `${user.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, user.length - 2)))}@${domain}`;
}

export async function GET() {
  const { mail } = await getCtxWithMail();
  return NextResponse.json(
    { mode: mail.mode, account: mask(mail.account), status: mail.status, lastPollAt: mail.lastPollAt, healthy: mail.mode !== "gmail" || (mail.status === "connected" && !mail.lastError) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
