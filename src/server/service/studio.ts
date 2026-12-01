import type { Queryable } from "../db/types";
import type { Signature } from "../engine/render";
import { CREATOR_EMAIL_KINDS, normaliseStyle, type CreatorEmailKind, type StyleIssue, type StyleSettings } from "../engine/style";
import { isTerminal } from "../engine/types";
import type { Ctx } from "./context";

/* ------------------------------------------------------------------ */
/* House style (versioned)                                             */
/* ------------------------------------------------------------------ */

export interface StyleVersion {
  version: number;
  settings: StyleSettings;
  note: string | null;
  createdAt: string;
}

function parseJson<T>(v: unknown): T {
  return (typeof v === "string" ? JSON.parse(v) : v) as T;
}

/** The style every new creator email is written with. Version 0 = the built-in wording. */
export async function currentStyle(q: Queryable, ctx: Ctx): Promise<{ version: number; sig: Signature }> {
  const r = await q.query<{ id: string; settings: unknown }>("select id, settings from email_styles order by id desc limit 1");
  const row = r.rows[0];
  if (!row) return { version: 0, sig: ctx.config.signature };
  return { version: Number(row.id), sig: { ...ctx.config.signature, style: parseJson<StyleSettings>(row.settings) } };
}

export async function listStyleVersions(ctx: Ctx, limit = 20): Promise<StyleVersion[]> {
  const r = await ctx.db.query<{ id: string; settings: unknown; note: string | null; created_at: Date | string }>(
    "select id, settings, note, created_at from email_styles order by id desc limit $1",
    [limit],
  );
  return r.rows.map((x) => ({ version: Number(x.id), settings: parseJson<StyleSettings>(x.settings), note: x.note, createdAt: new Date(x.created_at).toISOString() }));
}

/**
 * Saves a new style version (used by every email queued from now on) and marks the
 * feedback it answers as applied. Wording is validated first; nothing is stored on error.
 */
export async function saveStyle(
  ctx: Ctx,
  input: { settings: unknown; note?: unknown; feedbackIds?: unknown },
): Promise<{ ok: true; version: number } | { ok: false; issues: StyleIssue[] }> {
  const v = normaliseStyle(input.settings);
  if (!v.ok) return v;
  const note = typeof input.note === "string" ? input.note.replace(/\s+/g, " ").trim().slice(0, 500) || null : null;
  const ids = Array.isArray(input.feedbackIds) ? input.feedbackIds.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100) : [];
  const now = ctx.clock.now();
  const version = await ctx.db.tx(async (q) => {
    const r = await q.query<{ id: string }>("insert into email_styles (settings, note, created_at) values ($1, $2, $3) returning id", [JSON.stringify(v.settings), note, now]);
    const id = Number(r.rows[0].id);
    for (const f of ids) await q.query("update email_feedback set status = 'APPLIED', applied_in = $2 where id = $1 and status = 'OPEN'", [f, id]);
    return id;
  });
  return { ok: true, version };
}

/* ------------------------------------------------------------------ */
/* Feedback                                                            */
/* ------------------------------------------------------------------ */

export interface FeedbackItem {
  id: number;
  messageId: string | null;
  emailKind: string | null;
  inviteId: string | null;
  feedback: string;
  status: "OPEN" | "APPLIED" | "DISMISSED";
  appliedIn: number | null;
  createdAt: string;
}

export async function addFeedback(
  ctx: Ctx,
  input: { messageId?: unknown; emailKind?: unknown; feedback?: unknown },
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const text = typeof input.feedback === "string" ? input.feedback.trim() : "";
  if (text.length < 3) return { ok: false, error: "Write what should change next time." };
  if (text.length > 1000) return { ok: false, error: "Keep feedback under 1,000 characters." };
  let messageId: string | null = null;
  let kind: string | null = typeof input.emailKind === "string" && (CREATOR_EMAIL_KINDS as readonly string[]).includes(input.emailKind) ? input.emailKind : null;
  if (typeof input.messageId === "string" && input.messageId) {
    const m = await ctx.db.query<{ id: string; kind: string }>("select id, kind from messages where id::text = $1 and direction = 'OUT' and audience = 'CREATOR'", [input.messageId]);
    if (!m.rows[0]) return { ok: false, error: "That email was not found." };
    messageId = m.rows[0].id;
    kind = m.rows[0].kind;
  }
  const r = await ctx.db.query<{ id: string }>(
    "insert into email_feedback (message_id, email_kind, feedback, created_at) values ($1, $2, $3, $4) returning id",
    [messageId, kind, text, ctx.clock.now()],
  );
  return { ok: true, id: Number(r.rows[0].id) };
}

export async function setFeedbackStatus(ctx: Ctx, id: number, status: "OPEN" | "DISMISSED"): Promise<boolean> {
  const r = await ctx.db.query("update email_feedback set status = $2, applied_in = case when $2 = 'OPEN' then null else applied_in end where id = $1", [id, status]);
  return r.rowCount > 0;
}

export async function listFeedback(ctx: Ctx, limit = 100): Promise<FeedbackItem[]> {
  const r = await ctx.db.query<Record<string, unknown>>(
    `select f.id, f.message_id, f.email_kind, f.feedback, f.status, f.applied_in, f.created_at, i.invite_id
       from email_feedback f
       left join messages m on m.id = f.message_id
       left join invitations i on i.id = m.invitation_id
      order by (f.status = 'OPEN') desc, f.id desc
      limit $1`,
    [limit],
  );
  return r.rows.map((x) => ({
    id: Number(x.id),
    messageId: (x.message_id as string) ?? null,
    emailKind: (x.email_kind as string) ?? null,
    inviteId: (x.invite_id as string) ?? null,
    feedback: String(x.feedback),
    status: x.status as FeedbackItem["status"],
    appliedIn: x.applied_in == null ? null : Number(x.applied_in),
    createdAt: new Date(x.created_at as string).toISOString(),
  }));
}

/* ------------------------------------------------------------------ */
/* History: sent emails and campaigns                                  */
/* ------------------------------------------------------------------ */

export interface SentEmail {
  id: string;
  kind: string;
  inviteId: string | null;
  creatorName: string | null;
  campaign: string | null;
  runToken: string | null;
  fileName: string | null;
  to: string;
  subject: string;
  body: string;
  status: string;
  sentAt: string | null;
  queuedAt: string;
  styleVersion: number | null;
  feedbackCount: number;
}

export async function listSentEmails(ctx: Ctx, opts: { kind?: string | null; limit?: number } = {}): Promise<SentEmail[]> {
  const kind = opts.kind && (CREATOR_EMAIL_KINDS as readonly string[]).includes(opts.kind) ? opts.kind : null;
  const r = await ctx.db.query<Record<string, unknown>>(
    `select m.id, m.kind, m.to_addr, m.subject, m.body_text, m.status, m.sent_at, m.created_at, m.style_version,
            i.invite_id, i.creator_name, i.campaign, r.access_token, r.file_name,
            (select count(*)::int from email_feedback f where f.message_id = m.id) as feedback_count
       from messages m
       left join invitations i on i.id = m.invitation_id
       left join runs r on r.id = m.run_id
      where m.direction = 'OUT' and m.audience = 'CREATOR' and m.status <> 'CANCELLED'
        and ($1::text is null or m.kind = $1)
      order by m.seq desc
      limit $2`,
    [kind, Math.min(Math.max(opts.limit ?? 50, 1), 200)],
  );
  return r.rows.map((x) => ({
    id: String(x.id),
    kind: String(x.kind),
    inviteId: (x.invite_id as string) ?? null,
    creatorName: (x.creator_name as string) ?? null,
    campaign: (x.campaign as string) ?? null,
    runToken: (x.access_token as string) ?? null,
    fileName: (x.file_name as string) ?? null,
    to: String(x.to_addr),
    subject: String(x.subject),
    body: String(x.body_text),
    status: String(x.status),
    sentAt: x.sent_at ? new Date(x.sent_at as string).toISOString() : null,
    queuedAt: new Date(x.created_at as string).toISOString(),
    styleVersion: x.style_version == null ? null : Number(x.style_version),
    feedbackCount: Number(x.feedback_count ?? 0),
  }));
}

export interface RunSummary {
  token: string;
  fileName: string;
  receivedAt: string;
  status: "ACTIVE" | "COMPLETE";
  invitations: number;
  confirmed: number;
  declined: number;
  noResponse: number;
  escalated: number;
  open: number;
  emailsSent: number;
  /** Distinct campaign names in workbook order. */
  campaigns: string[];
  /** Distinct creators invited. */
  creators: number;
  /** Sum of confirmed fees (paise). */
  committedPaise: number;
  /** Sum of approved maximums across all invitations (paise). */
  maxBudgetPaise: number;
  deadlineAt: string;
  completedAt: string | null;
}

export async function listRuns(ctx: Ctx, limit = 30): Promise<RunSummary[]> {
  const r = await ctx.db.query<Record<string, unknown>>(
    `select r.access_token, r.file_name, r.received_at, r.status, r.deadline_at, r.completed_at,
            (select json_agg(i.state) from invitations i where i.run_id = r.id) as states,
            (select json_agg(c.campaign order by c.first) from (select campaign, min(position) as first from invitations where run_id = r.id group by campaign) c) as campaigns,
            (select count(distinct lower(i.creator_email))::int from invitations i where i.run_id = r.id) as creators,
            (select coalesce(sum(i.accepted_fee_paise) filter (where i.state = 'CONFIRMED'), 0)::bigint from invitations i where i.run_id = r.id) as committed,
            (select coalesce(sum(i.max_fee_paise), 0)::bigint from invitations i where i.run_id = r.id) as max_budget,
            (select count(*)::int from messages m where m.run_id = r.id and m.direction = 'OUT' and m.audience = 'CREATOR' and m.status = 'SENT') as sent
       from runs r
      order by r.received_at desc
      limit $1`,
    [Math.min(Math.max(limit, 1), 100)],
  );
  return r.rows.map((x) => {
    const states = (typeof x.states === "string" ? JSON.parse(x.states) : (x.states as string[] | null)) ?? [];
    const count = (s: string) => states.filter((v: string) => v === s).length;
    return {
      token: String(x.access_token),
      fileName: String(x.file_name),
      receivedAt: new Date(x.received_at as string).toISOString(),
      status: x.status as RunSummary["status"],
      invitations: states.length,
      confirmed: count("CONFIRMED"),
      declined: count("DECLINED"),
      noResponse: count("NO_RESPONSE"),
      escalated: count("ESCALATED"),
      open: states.filter((v: string) => !isTerminal(v)).length,
      emailsSent: Number(x.sent ?? 0),
      campaigns: (typeof x.campaigns === "string" ? JSON.parse(x.campaigns) : (x.campaigns as string[] | null)) ?? [],
      creators: Number(x.creators ?? 0),
      committedPaise: Number(x.committed ?? 0),
      maxBudgetPaise: Number(x.max_budget ?? 0),
      deadlineAt: new Date(x.deadline_at as string).toISOString(),
      completedAt: x.completed_at ? new Date(x.completed_at as string).toISOString() : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Large uploads in parts                                              */
/* ------------------------------------------------------------------ */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_UPLOAD_PARTS = 16;

export async function storeUploadPart(ctx: Ctx, key: string, index: number, count: number, data: Buffer): Promise<void> {
  const now = ctx.clock.now();
  // Parts older than an hour are abandoned uploads.
  await ctx.db.query("delete from upload_parts where created_at < $1", [new Date(now.getTime() - 3_600_000)]);
  await ctx.db.query(
    `insert into upload_parts (upload_key, part_index, part_count, data, created_at) values ($1, $2, $3, $4, $5)
     on conflict (upload_key, part_index) do update set data = excluded.data, part_count = excluded.part_count, created_at = excluded.created_at`,
    [key, index, count, data, now],
  );
}

/** Joins the parts of one upload in order; null when any part is missing or the total is too large. */
export async function assembleUpload(ctx: Ctx, key: string): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
  const r = await ctx.db.query<{ part_index: number; part_count: number; data: Uint8Array | Buffer }>(
    "select part_index, part_count, data from upload_parts where upload_key = $1 order by part_index",
    [key],
  );
  if (!r.rows.length) return { ok: false, error: "The upload did not arrive. Press Upload again." };
  const count = Number(r.rows[0].part_count);
  if (r.rows.length !== count || r.rows.some((x, i) => Number(x.part_index) !== i || Number(x.part_count) !== count)) {
    return { ok: false, error: "Part of the file is missing. Press Upload again." };
  }
  const buffer = Buffer.concat(r.rows.map((x) => Buffer.from(x.data)));
  await ctx.db.query("delete from upload_parts where upload_key = $1", [key]);
  if (buffer.length > MAX_UPLOAD_BYTES) return { ok: false, error: "That file is larger than 10 MB. Upload the roster workbook only." };
  return { ok: true, buffer };
}

export type { CreatorEmailKind };
