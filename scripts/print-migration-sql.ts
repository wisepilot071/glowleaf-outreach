import { loadMigrations, splitSql } from "../src/server/db/migrate";

const dir = process.argv[2];
const out: string[] = ["create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())"];
for (const m of loadMigrations(dir || undefined)) {
  out.push(...splitSql(m.sql));
  out.push(`insert into schema_migrations (id) values ('${m.id}')`);
}
console.log(JSON.stringify(out.map((s) => s.replace(/\s+/g, " "))));
