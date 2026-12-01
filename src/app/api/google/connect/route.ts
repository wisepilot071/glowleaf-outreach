import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { GOOGLE_SCOPES } from "@/server/mail/gmail";
import { allowedGoogleAccounts, getCtx, googleClient } from "@/server/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Starts "Connect Gmail" (Google OAuth, offline access). Only accounts listed in
 * GOOGLE_ALLOWED_ACCOUNTS can finish the flow; the redirect URI
 * {APP_BASE_URL}/api/google/callback must be registered on the OAuth client.
 */
export async function GET() {
  const client = googleClient();
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  if (!client || !base || !allowedGoogleAccounts().length) return NextResponse.json({ error: "Gmail connection is not configured" }, { status: 503 });
  const ctx = await getCtx();
  const state = crypto.randomBytes(24).toString("base64url");
  await ctx.db.query("insert into oauth_states (state, created_at) values ($1, $2)", [state, ctx.clock.now()]);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: `${base}/api/google/callback`,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  }).toString();
  const res = NextResponse.redirect(url.toString(), 302);
  res.cookies.set("glowleaf_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google", maxAge: 600 });
  return res;
}
