import crypto from "node:crypto";
import { FakeClock } from "@/server/clock";
import { migrate } from "@/server/db/migrate";
import { createPgliteDb } from "@/server/db/pglite";
import { createPostgresDb } from "@/server/db/postgres";
import type { Db } from "@/server/db/types";
import { rulesInterpreter } from "@/server/engine/interpret";
import { TestTransport } from "@/server/mail/test-transport";
import { DEFAULT_CONFIG, type AppConfig, type Ctx } from "@/server/service/context";
import { processDue } from "@/server/service/scheduler";
import { injectReply } from "@/server/service/testkit";
import { submitRoster } from "@/server/service/upload";
import { getRunView } from "@/server/service/view";

export const T0 = "2026-11-29T04:30:00.000Z"; // 10:00 IST

export interface Harness {
  ctx: Ctx;
  db: Db;
  clock: FakeClock;
  mail: TestTransport;
  close(): Promise<void>;
}

/** Fresh database per test (embedded Postgres; TEST_DATABASE_URL uses a real server instead). */
export async function harness(config: Partial<AppConfig> = {}): Promise<Harness> {
  let db: Db;
  if (process.env.TEST_DATABASE_URL) {
    db = createPostgresDb(process.env.TEST_DATABASE_URL);
    await db.query("drop schema if exists public cascade");
    await db.query("create schema public");
  } else db = await createPgliteDb();
  await migrate(db);
  const clock = new FakeClock(T0);
  const mail = new TestTransport();
  const ctx: Ctx = { db, clock, transport: mail, interpreter: rulesInterpreter, config: { ...DEFAULT_CONFIG, ...config } };
  return { ctx, db, clock, mail, close: () => db.close() };
}

export async function upload(h: Harness, buffer: Buffer, opts: { fileName?: string; key?: string; confirmNew?: boolean } = {}) {
  const res = await submitRoster(h.ctx, { buffer, fileName: opts.fileName ?? "roster.xlsx", submissionKey: opts.key ?? crypto.randomUUID(), confirmNew: opts.confirmNew });
  if (res.kind === "created" || res.kind === "existing") await processDue(h.ctx);
  return res;
}

export async function reply(h: Harness, token: string, inviteId: string, text: string, extra: Partial<Parameters<typeof injectReply>[1]> = {}) {
  const r = await injectReply(h.ctx, { runToken: token, inviteId, text, ...extra });
  await processDue(h.ctx);
  return r;
}

export async function view(h: Harness, token: string) {
  const v = await getRunView(h.ctx, token);
  if (!v) throw new Error("run not found");
  return v;
}

export async function state(h: Harness, token: string, inviteId: string) {
  const v = await view(h, token);
  const inv = v.invitations.find((i) => i.inviteId === inviteId);
  if (!inv) throw new Error(`no ${inviteId}`);
  return inv;
}

export async function advanceTo(h: Harness, minutesAfterT0: number) {
  h.clock.set(new Date(new Date(T0).getTime() + minutesAfterT0 * 60_000));
  return processDue(h.ctx);
}

export function summaryOf(h: Harness, manager = "manager@glowleaf.test") {
  return h.mail.to(manager).filter((m) => m.subject === "Creator outreach summary");
}
