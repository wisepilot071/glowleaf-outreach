/** npm run db:migrate — applies migrations/*.sql to DATABASE_URL (or the local embedded database). */
import { getDb } from "../src/server/runtime-db";
import { migrate } from "../src/server/db/migrate";

async function main() {
  const db = await getDb({ migrate: false });
  const applied = await migrate(db);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database already up to date.");
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
