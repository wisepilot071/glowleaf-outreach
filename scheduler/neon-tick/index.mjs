// Neon Function "glowtick": invoked every minute by a Neon schedule trigger.
// Reads the scheduler token from the app database (DATABASE_URL is injected by Neon)
// over Neon's HTTP SQL endpoint, then calls the app's tick endpoint with it.
// No dependencies; deploy this single file as index.mjs.

async function sql(query, params = []) {
  const url = new URL(process.env.DATABASE_URL);
  const res = await fetch(`https://${url.hostname}/sql`, {
    method: "POST",
    headers: { "Neon-Connection-String": process.env.DATABASE_URL, "Content-Type": "application/json" },
    body: JSON.stringify({ query, params }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`sql ${res.status}`);
  return (await res.json()).rows;
}

export default async function handler(request) {
  if (request.method !== "POST" || !request.headers.get("x-neon-trigger-invocation-id")) {
    return Response.json({ error: "not a trigger call" }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const scheduledAt = body?.data?.scheduled_at ?? new Date().toISOString();
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  if (!base) return Response.json({ error: "APP_BASE_URL not set" }, { status: 500 });
  const rows = await sql("select value from app_settings where key = 'scheduler_token'");
  const token = rows[0]?.value;
  if (!token) return Response.json({ error: "scheduler token missing" }, { status: 500 });
  const started = Date.now();
  const res = await fetch(`${base}/api/cron/tick`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(55_000),
  });
  const text = await res.text();
  console.log(`tick ${scheduledAt}: ${res.status} in ${Date.now() - started}ms ${text.slice(0, 300)}`);
  return Response.json({ ok: res.ok, status: res.status, scheduled_at: scheduledAt }, { status: res.ok ? 200 : 502 });
}
