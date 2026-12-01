import { NextResponse } from "next/server";
import { saveGmailAccount } from "@/server/mail/gmail";
import { allowedGoogleAccounts, getCtx, googleClient } from "@/server/runtime";
import { keyFrom } from "@/server/secretbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function back(base: string, result: string) {
  const res = NextResponse.redirect(`${base}/?gmail=${result}`, 302);
  res.cookies.delete({ name: "glowleaf_oauth_state", path: "/api/google" });
  return res;
}

/** Google redirects here after consent. Verifies state, the account allowlist and the Gmail scopes, then stores the refresh token encrypted. */
export async function GET(req: Request) {
  const client = googleClient();
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  const allowed = allowedGoogleAccounts();
  if (!client || !base || !allowed.length) return NextResponse.json({ error: "Gmail connection is not configured" }, { status: 503 });
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") ?? "";
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)glowleaf_oauth_state=([^;]+)/)?.[1] ?? "";
  if (!code || !state || state !== cookie) return back(base, "error");

  const ctx = await getCtx();
  const st = await ctx.db.query<{ created_at: Date }>("update oauth_states set used = true where state = $1 and used = false returning created_at", [state]);
  const created = st.rows[0] ? new Date(st.rows[0].created_at) : null;
  if (!created || ctx.clock.now().getTime() - created.getTime() > 10 * 60_000) return back(base, "error");

  const tok = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: `${base}/api/google/callback`, grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(10_000),
  });
  const t = (await tok.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!tok.ok || !t.access_token || !t.refresh_token) return back(base, "error");
  const scopes = t.scope ?? "";
  if (!/gmail\.send/.test(scopes) || !/gmail\.readonly/.test(scopes)) return back(base, "scopes");

  const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(10_000) });
  const email = ((await prof.json().catch(() => ({}))) as { emailAddress?: string }).emailAddress?.toLowerCase();
  if (!prof.ok || !email) return back(base, "error");
  if (!allowed.includes(email)) return back(base, "denied");

  const now = ctx.clock.now();
  await saveGmailAccount(ctx.db, keyFrom(process.env.TOKEN_ENCRYPTION_KEY), {
    email,
    refreshToken: t.refresh_token,
    accessToken: t.access_token,
    expiresAt: new Date(now.getTime() + (t.expires_in ?? 3600) * 1000),
    scopes,
    now,
  });
  return back(base, "connected");
}
