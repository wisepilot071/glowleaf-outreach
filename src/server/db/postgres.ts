import { Pool, types } from "pg";
import type { Db, Queryable, Row } from "./types";

// Return int8 (paise) as JS numbers; amounts are far below 2^53.
types.setTypeParser(20, (v) => Number(v));

export function createPostgresDb(connectionString: string): Db {
  const pool = new Pool({
    connectionString,
    max: Number(process.env.PG_POOL_MAX ?? 3),
    ssl: /localhost|127\.0\.0\.1/.test(connectionString) ? undefined : { rejectUnauthorized: false },
    idleTimeoutMillis: 10_000,
  });
  const base: Queryable = {
    async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
      const res = await pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
    },
  };
  return {
    kind: "postgres",
    query: base.query,
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const q: Queryable = {
          async query<R extends Row = Row>(sql: string, params: unknown[] = []) {
            const res = await client.query(sql, params);
            return { rows: res.rows as R[], rowCount: res.rowCount ?? 0 };
          },
        };
        const out = await fn(q);
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}
