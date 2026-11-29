/**
 * npm run scheduler:setup
 * Installs an every-minute job inside Supabase Postgres (pg_cron + pg_net) that calls
 * POST {APP_BASE_URL}/api/cron/tick with the bearer CRON_SECRET kept in Supabase Vault.
 * Reads DATABASE_URL, APP_BASE_URL and CRON_SECRET from the environment; prints no secrets.
 */
import { createPostgresDb } from "../src/server/db/postgres";

async function main() {
  const url = process.env.DATABASE_URL;
  const base = process.env.APP_BASE_URL?.replace(/\/$/, "");
  const secret = process.env.CRON_SECRET;
  if (!url || !base || !secret) throw new Error("DATABASE_URL, APP_BASE_URL and CRON_SECRET are required");
  const db = createPostgresDb(url);
  await db.query("create extension if not exists pg_cron");
  await db.query("create extension if not exists pg_net");
  const existing = await db.query("select id from vault.secrets where name = 'glowleaf_cron_secret'");
  if (existing.rows[0]) await db.query("select vault.update_secret($1::uuid, $2)", [existing.rows[0].id, secret]);
  else await db.query("select vault.create_secret($1, 'glowleaf_cron_secret', 'Bearer secret for the Glowleaf tick endpoint')", [secret]);
  const command = `select net.http_post(
      url := '${base}/api/cron/tick',
      headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'glowleaf_cron_secret'), 'Content-Type', 'application/json'),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    )`;
  await db.query("select cron.unschedule(jobid) from cron.job where jobname = 'glowleaf-tick'");
  await db.query("select cron.schedule('glowleaf-tick', '* * * * *', $1)", [command]);
  const job = await db.query("select jobid, schedule, active from cron.job where jobname = 'glowleaf-tick'");
  console.log("Scheduled:", job.rows[0]);
  await db.close();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
