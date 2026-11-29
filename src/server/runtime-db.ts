import path from "node:path";
import { migrate } from "./db/migrate";
import type { Db } from "./db/types";

const g = globalThis as unknown as { __glowleafDb?: Promise<Db> };

/**
 * DATABASE_URL → PostgreSQL (production). Without it, an embedded PGlite
 * database under .data/ is used for local development only.
 */
export function getDb(opts: { migrate?: boolean } = {}): Promise<Db> {
  if (!g.__glowleafDb) {
    g.__glowleafDb = (async () => {
      const url = process.env.DATABASE_URL;
      if (url) {
        const { createPostgresDb } = await import("./db/postgres");
        return createPostgresDb(url);
      }
      if (process.env.VERCEL) throw new Error("DATABASE_URL is not configured");
      const { createPgliteDb } = await import("./db/pglite");
      const fs = await import("node:fs");
      fs.mkdirSync(path.join(/*turbopackIgnore: true*/ process.cwd(), ".data"), { recursive: true });
      const db = await createPgliteDb(path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "pglite"));
      if (opts.migrate !== false) await migrate(db);
      return db;
    })().catch((e) => {
      g.__glowleafDb = undefined;
      throw e;
    });
  }
  return g.__glowleafDb;
}
