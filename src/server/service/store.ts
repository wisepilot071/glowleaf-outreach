import crypto from "node:crypto";
import type { Queryable, Row } from "../db/types";
import type { Brief, InvitationState, NegotiationView } from "../engine/types";
import type { Ctx } from "./context";

export function newId(): string {
  return crypto.randomUUID();
}

export function newToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

const n = (v: unknown): number | null => (v == null ? null : Number(v));
const d = (v: unknown): Date | null => (v == null ? null : v instanceof Date ? v : new Date(String(v)));

export interface InvitationRow {
  id: string;
  run_id: string;
  position: number;
  invite_id: string;
  creator_id: string;
  creator_name: string;
  creator_email: string;
  niche: string | null;
  manager_email: string;
  campaign: string;
  deliverables: string;
  post_deadline: string;
  product: string | null;
  brief: string | null;
  exclusivity_terms: string | null;
  usage_terms: string | null;
  standard_fee_paise: number;
  max_fee_paise: number;
  reply_token: string;
  thread_ref: string | null;
  state: InvitationState;
  current_offer_paise: number | null;
  current_offer_message_id: string | null;
  accepted_fee_paise: number | null;
  acceptance_message_id: string | null;
  acceptance_evidence: string | null;
  counter_used: boolean;
  step_offers_used: number;
  clarification_used: boolean;
  reminder_used: boolean;
  creator_replied: boolean;
  final_reason: string | null;
  delivery_problem: string | null;
  last_action: string | null;
  closed_at: Date | null;
  updated_at: Date;
  version: number;
}

export function mapInvitation(r: Row): InvitationRow {
  return {
    ...(r as unknown as InvitationRow),
    position: Number(r.position),
    standard_fee_paise: Number(r.standard_fee_paise),
    max_fee_paise: Number(r.max_fee_paise),
    current_offer_paise: n(r.current_offer_paise),
    step_offers_used: Number(r.step_offers_used ?? 0),
    accepted_fee_paise: n(r.accepted_fee_paise),
    closed_at: d(r.closed_at),
    updated_at: d(r.updated_at)!,
    version: Number(r.version),
  };
}

export interface RunRow {
  id: string;
  access_token: string;
  submission_key: string;
  file_name: string;
  file_sha256: string;
  received_at: Date;
  reminder_at: Date;
  cutoff_at: Date;
  deadline_at: Date;
  status: "ACTIVE" | "COMPLETE";
  completed_at: Date | null;
  invitation_count: number;
}

export function mapRun(r: Row): RunRow {
  return {
    ...(r as unknown as RunRow),
    received_at: d(r.received_at)!,
    reminder_at: d(r.reminder_at)!,
    cutoff_at: d(r.cutoff_at)!,
    deadline_at: d(r.deadline_at)!,
    completed_at: d(r.completed_at),
    invitation_count: Number(r.invitation_count),
  };
}

export interface MessageRow {
  id: string;
  seq: number;
  run_id: string | null;
  invitation_id: string | null;
  direction: "OUT" | "IN";
  kind: string;
  audience: "CREATOR" | "MANAGER" | "SYSTEM";
  dedupe_key: string;
  to_addr: string;
  from_addr: string;
  reply_to: string | null;
  subject: string;
  body_text: string;
  in_reply_to: string | null;
  references_hdr: string | null;
  rfc_message_id: string | null;
  offer_paise: number | null;
  provider_id: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
  next_attempt_at: Date | null;
  locked_until: Date | null;
  sent_at: Date | null;
  delivered_at: Date | null;
  received_at: Date | null;
  authored_text: string | null;
  raw: { headers?: Record<string, string>; html?: string | null; to?: string[]; references?: string[] } | null;
  interpretation: unknown;
  match_method: string | null;
  thread_ref: string | null;
  processed_at: Date | null;
  created_at: Date;
}

export function mapMessage(r: Row): MessageRow {
  const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v ?? null);
  return {
    ...(r as unknown as MessageRow),
    seq: Number(r.seq),
    offer_paise: n(r.offer_paise),
    attempts: Number(r.attempts),
    next_attempt_at: d(r.next_attempt_at),
    locked_until: d(r.locked_until),
    sent_at: d(r.sent_at),
    delivered_at: d(r.delivered_at),
    received_at: d(r.received_at),
    processed_at: d(r.processed_at),
    created_at: d(r.created_at)!,
    raw: parse(r.raw),
    interpretation: parse(r.interpretation),
  };
}

export function briefOf(inv: InvitationRow): Brief {
  return {
    inviteId: inv.invite_id,
    creatorName: inv.creator_name,
    niche: inv.niche,
    campaign: inv.campaign,
    deliverables: inv.deliverables,
    postDeadline: inv.post_deadline,
    product: inv.product,
    brief: inv.brief,
    exclusivityTerms: inv.exclusivity_terms,
    usageTerms: inv.usage_terms,
  };
}

export function viewOf(inv: InvitationRow): NegotiationView {
  return {
    state: inv.state,
    standardFeePaise: inv.standard_fee_paise,
    maxFeePaise: inv.max_fee_paise,
    currentOfferPaise: inv.current_offer_paise,
    counterUsed: inv.counter_used,
    stepOffersUsed: inv.step_offers_used,
    clarificationUsed: inv.clarification_used,
    creatorReplied: inv.creator_replied,
    brief: briefOf(inv),
  };
}

export async function loadInvitation(q: Queryable, id: string, forUpdate = false): Promise<InvitationRow | null> {
  const r = await q.query(`select * from invitations where id = $1${forUpdate ? " for update" : ""}`, [id]);
  return r.rows[0] ? mapInvitation(r.rows[0]) : null;
}

export async function loadRun(q: Queryable, id: string, forUpdate = false): Promise<RunRow | null> {
  const r = await q.query(`select * from runs where id = $1${forUpdate ? " for update" : ""}`, [id]);
  return r.rows[0] ? mapRun(r.rows[0]) : null;
}

export async function logEvent(q: Queryable, at: Date, runId: string | null, invitationId: string | null, type: string, detail: string): Promise<void> {
  await q.query("insert into events (run_id, invitation_id, at, type, detail) values ($1, $2, $3, $4, $5)", [runId, invitationId, at, type, detail]);
}

export function replyAddress(ctx: Ctx, inv: Pick<InvitationRow, "reply_token">): string | null {
  if (!ctx.config.inboundDomain) return null;
  return `reply+${inv.reply_token}@${ctx.config.inboundDomain}`;
}

export interface QueueInput {
  runId: string | null;
  invitationId: string | null;
  kind: string;
  audience: "CREATOR" | "MANAGER";
  dedupeKey: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  body: string;
  inReplyTo?: string | null;
  references?: string | null;
  offerPaise?: number | null;
  /** The invitation's approved maximum; any offer above it is refused before anything is stored. */
  capPaise?: number | null;
  /** Writing-studio style version the body was written with (creator mail). */
  styleVersion?: number | null;
}

export class OfferAboveCap extends Error {}

/** Records the intent to send. Returns the message id, or null if this logical send already exists. */
export async function queueMessage(q: Queryable, ctx: Ctx, m: QueueInput, now: Date): Promise<string | null> {
  if (m.offerPaise != null) {
    if (m.capPaise == null || m.offerPaise > m.capPaise || m.offerPaise <= 0) {
      throw new OfferAboveCap(`refusing to render an offer of ${m.offerPaise} paise above the cap ${m.capPaise}`);
    }
  }
  const id = newId();
  const r = await q.query(
    `insert into messages (id, run_id, invitation_id, direction, kind, audience, dedupe_key, to_addr, from_addr, reply_to,
       subject, body_text, in_reply_to, references_hdr, offer_paise, status, next_attempt_at, created_at, style_version)
     values ($1,$2,$3,'OUT',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'QUEUED',$15,$15,$16)
     on conflict (dedupe_key) do nothing returning id`,
    [id, m.runId, m.invitationId, m.kind, m.audience, m.dedupeKey, m.to.toLowerCase(), ctx.config.mailFrom, m.replyTo ?? null, m.subject, m.body, m.inReplyTo ?? null, m.references ?? null, m.offerPaise ?? null, now, m.styleVersion ?? null],
  );
  return r.rows[0] ? String(r.rows[0].id) : null;
}

/** The manager's own view of a run (only their invitations), as an absolute link; null without APP_BASE_URL. */
export async function managerReviewUrl(q: Queryable, ctx: Ctx, runId: string, managerEmail: string): Promise<string | null> {
  const base = ctx.config.appBaseUrl?.replace(/\/+$/, "");
  if (!base) return null;
  const r = await q.query<{ token: string }>("select token from manager_views where run_id = $1 and manager_email = $2", [runId, managerEmail]);
  return r.rows[0] ? `${base}/runs/${r.rows[0].token}` : null;
}

/** Threading headers for the next creator email: reply to the creator's latest message. */
export async function threadHeaders(q: Queryable, invitationId: string): Promise<{ inReplyTo: string | null; references: string | null }> {
  const r = await q.query<{ rfc_message_id: string }>(
    "select rfc_message_id from messages where invitation_id = $1 and direction = 'IN' and rfc_message_id is not null order by seq",
    [invitationId],
  );
  const ids = r.rows.map((x) => x.rfc_message_id).slice(-10);
  return { inReplyTo: ids[ids.length - 1] ?? null, references: ids.length ? ids.join(" ") : null };
}

export async function cancelPendingReminder(q: Queryable, invitationId: string, now: Date, note: string): Promise<void> {
  await q.query(
    "update scheduled_actions set status = 'CANCELLED', done_at = $2, note = $3 where invitation_id = $1 and kind = 'REMINDER' and status = 'PENDING'",
    [invitationId, now, note],
  );
}

export async function isSuppressed(q: Queryable, email: string): Promise<boolean> {
  const r = await q.query("select 1 from suppressions where email = $1", [email.toLowerCase()]);
  return r.rows.length > 0;
}
