import { PGlite } from "@electric-sql/pglite";
import type { Db, Queryable, Row } from "./types";

/** Embedded Postgres used for local development and the automated tests. */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  const wrap = (q: { query: PGlite["query"] }): Queryable => ({
    async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
      const res = await q.query<T>(sql, params as never[]);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
  });
  const base = wrap(pg);
  return {
    kind: "pglite",
    query: base.query,
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      return pg.transaction(async (t) => fn(wrap(t)));
    },
    async close() {
      if (!pg.closed) await pg.close();
    },
  };
}
