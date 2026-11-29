import "server-only";
import { offsetClock, systemClock } from "./clock";
import { DEFAULT_SIGNATURE } from "./engine/render";
import { rulesInterpreter } from "./engine/interpret";
import { ResendTransport } from "./mail/resend";
import { TestTransport } from "./mail/test-transport";
import type { MailTransport } from "./mail/transport";
import { getDb } from "./runtime-db";
import { DEFAULT_CONFIG, type AppConfig, type Ctx } from "./service/context";

const g = globalThis as unknown as { __glowleafTestMail?: TestTransport };

/** Test controls (simulated replies, clock offset) exist only outside Vercel production. */
export function testControlsEnabled(): boolean {
  return process.env.TEST_CONTROLS === "1" && process.env.VERCEL_ENV !== "production";
}

export function mailMode(): "resend" | "test" {
  return process.env.RESEND_API_KEY && process.env.MAIL_TRANSPORT !== "test" ? "resend" : "test";
}

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
}

export function configFromEnv(): AppConfig {
  const allowed = (process.env.EMAIL_ALLOWED_RECIPIENTS ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return {
    ...DEFAULT_CONFIG,
    mailFrom: process.env.MAIL_FROM || DEFAULT_CONFIG.mailFrom,
    // Without a configured receiving domain, live mail carries no Reply-To rather than an unroutable one.
    inboundDomain: process.env.INBOUND_DOMAIN || (mailMode() === "resend" ? "" : DEFAULT_CONFIG.inboundDomain),
    reminderAfterMin: num(process.env.REMINDER_AFTER_MINUTES, DEFAULT_CONFIG.reminderAfterMin),
    cutoffAfterMin: num(process.env.CUTOFF_AFTER_MINUTES, DEFAULT_CONFIG.cutoffAfterMin),
    reportDeadlineMin: num(process.env.REPORT_DEADLINE_MINUTES, DEFAULT_CONFIG.reportDeadlineMin),
    signature: { brandName: process.env.BRAND_NAME || DEFAULT_SIGNATURE.brandName, signOff: process.env.SIGN_OFF || DEFAULT_SIGNATURE.signOff },
    appBaseUrl: process.env.APP_BASE_URL || null,
    allowedRecipients: allowed.length ? allowed : null,
  };
}

export function transportFromEnv(): MailTransport {
  if (mailMode() === "resend") return new ResendTransport(process.env.RESEND_API_KEY!);
  g.__glowleafTestMail ??= new TestTransport();
  return g.__glowleafTestMail;
}

export async function getCtx(): Promise<Ctx> {
  const db = await getDb();
  let clock = systemClock;
  if (testControlsEnabled()) {
    const r = await db.query<{ value: string }>("select value from app_settings where key = 'clock_offset_ms'");
    const offset = Number(r.rows[0]?.value ?? 0);
    if (offset) clock = offsetClock(offset);
  }
  return { db, clock, transport: transportFromEnv(), interpreter: rulesInterpreter, config: configFromEnv() };
}
