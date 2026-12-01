import { summaryLine } from "../engine/render";
import { isTerminal, type Outcome } from "../engine/types";
import { formatInr } from "../money";
import type { Ctx } from "./context";
import { mapInvitation, mapMessage, mapRun, type MessageRow } from "./store";

export interface ThreadEntry {
  at: string;
  kind: string;
  direction: "OUT" | "IN" | "EVENT";
  audience: string;
  subject?: string;
  body?: string;
  status?: string;
  detail?: string;
  error?: string | null;
}

export interface InvitationView {
  inviteId: string;
  position: number;
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  managerEmail: string;
  campaign: string;
  deliverables: string;
  postDeadline: string;
  standardFee: string;
  maxFee: string;
  currentOffer: string | null;
  state: string;
  terminal: boolean;
  acceptedFee: string | null;
  acceptanceEvidence: string | null;
  finalReason: string | null;
  deliveryProblem: string | null;
  lastAction: string | null;
  updatedAt: string;
  version: number;
  thread: ThreadEntry[];
}

export interface SummaryView {
  manager: string;
  subject: string;
  body: string;
  status: string;
  attempts: number;
  error: string | null;
  sentAt: string | null;
}

export interface RunView {
  scope: "run" | "manager";
  manager: string | null;
  fileName: string;
  status: "ACTIVE" | "COMPLETE";
  receivedAt: string;
  reminderAt: string;
  cutoffAt: string;
  deadlineAt: string;
  completedAt: string | null;
  now: string;
  invitationCount: number;
  counts: Record<string, number>;
  invitations: InvitationView[];
  expectedSummary: string[];
  summaries: SummaryView[];
  escalations: { inviteId: string; status: string; subject: string; to: string }[];
  /** Escalated invitations: which creator the manager must review, and why (brief: "That is the manager's call"). */
  needsDecision: NeedsDecision[];
  managerLinks: { manager: string; token: string }[];
  deliveryAttention: { inviteId: string | null; kind: string; to: string; status: string; error: string | null }[];
}

export interface NeedsDecision {
  inviteId: string;
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  managerEmail: string;
  campaign: string;
  deliverables: string;
  reason: string;
  creatorWords: string | null;
  feeUnderDiscussion: string | null;
  standardFee: string;
  maxFee: string;
  escalationSubject: string | null;
  escalationStatus: string | null;
  escalatedAt: string;
}

function entryOf(m: MessageRow): ThreadEntry {
  return {
    at: (m.direction === "IN" ? m.received_at ?? m.created_at : m.sent_at ?? m.created_at).toISOString(),
    kind: m.kind,
    direction: m.direction,
    audience: m.audience,
    subject: m.subject,
    body: m.direction === "IN" ? m.authored_text ?? m.body_text : m.body_text,
    status: m.status,
    error: m.last_error,
  };
}

/** Run-scoped read model. Looked up only by an unguessable token; nothing lists runs. */
export async function getRunView(ctx: Ctx, token: string): Promise<RunView | null> {
  if (!token || token.length < 16 || token.length > 64) return null;
  let scope: "run" | "manager" = "run";
  let manager: string | null = null;
  let runRow = (await ctx.db.query("select * from runs where access_token = $1", [token])).rows[0];
  if (!runRow) {
    const mv = (await ctx.db.query("select * from manager_views where token = $1", [token])).rows[0];
    if (!mv) return null;
    scope = "manager";
    manager = String(mv.manager_email);
    runRow = (await ctx.db.query("select * from runs where id = $1", [mv.run_id])).rows[0];
    if (!runRow) return null;
  }
  const run = mapRun(runRow);
  let invs = (await ctx.db.query("select * from invitations where run_id = $1 order by position", [run.id])).rows.map(mapInvitation);
  if (manager) invs = invs.filter((i) => i.manager_email === manager);
  const ids = invs.map((i) => i.id);
  const msgs = ids.length
    ? (await ctx.db.query("select * from messages where invitation_id = any($1::uuid[]) order by seq", [ids])).rows.map(mapMessage)
    : [];
  const events = ids.length
    ? (await ctx.db.query<{ invitation_id: string; at: Date; type: string; detail: string }>("select invitation_id, at, type, detail from events where invitation_id = any($1::uuid[]) order by id", [ids])).rows
    : [];
  const runMsgs = (await ctx.db.query("select * from messages where run_id = $1 and invitation_id is null order by seq", [run.id])).rows.map(mapMessage);

  const counts: Record<string, number> = {};
  const invitations: InvitationView[] = invs.map((i) => {
    counts[i.state] = (counts[i.state] ?? 0) + 1;
    const thread: ThreadEntry[] = [
      ...msgs.filter((m) => m.invitation_id === i.id && m.audience !== "MANAGER").map(entryOf),
      ...msgs.filter((m) => m.invitation_id === i.id && m.audience === "MANAGER").map(entryOf),
      ...events
        .filter((e) => e.invitation_id === i.id)
        .map((e) => ({ at: new Date(e.at).toISOString(), kind: e.type, direction: "EVENT" as const, audience: "SYSTEM", detail: e.detail })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    return {
      inviteId: i.invite_id,
      position: i.position,
      creatorId: i.creator_id,
      creatorName: i.creator_name,
      creatorEmail: i.creator_email,
      managerEmail: i.manager_email,
      campaign: i.campaign,
      deliverables: i.deliverables,
      postDeadline: i.post_deadline,
      standardFee: formatInr(i.standard_fee_paise),
      maxFee: formatInr(i.max_fee_paise),
      currentOffer: i.current_offer_paise != null ? formatInr(i.current_offer_paise) : null,
      state: i.state,
      terminal: isTerminal(i.state),
      acceptedFee: i.accepted_fee_paise != null ? formatInr(i.accepted_fee_paise) : null,
      acceptanceEvidence: i.acceptance_evidence,
      finalReason: i.final_reason,
      deliveryProblem: i.delivery_problem,
      lastAction: i.last_action,
      updatedAt: i.updated_at.toISOString(),
      version: i.version,
      thread,
    };
  });

  const summaries = runMsgs
    .filter((m) => m.kind === "SUMMARY" && (!manager || m.to_addr === manager))
    .map((m) => ({ manager: m.to_addr, subject: m.subject, body: m.body_text, status: m.status, attempts: m.attempts, error: m.last_error, sentAt: m.sent_at?.toISOString() ?? null }));
  const escalations = msgs
    .filter((m) => m.kind === "ESCALATION")
    .map((m) => ({ inviteId: invs.find((i) => i.id === m.invitation_id)?.invite_id ?? "", status: m.status, subject: m.subject, to: m.to_addr }));
  const needsDecision: NeedsDecision[] = invs
    .filter((i) => i.state === "ESCALATED")
    .map((i) => {
      const esc = msgs.find((m) => m.invitation_id === i.id && m.kind === "ESCALATION");
      const lastReply = msgs.filter((m) => m.invitation_id === i.id && m.direction === "IN" && m.kind === "REPLY").at(-1);
      const fee = esc ? /^Fee under discussion: (₹[\d,]+)/m.exec(esc.body_text)?.[1] ?? null : null;
      return {
        inviteId: i.invite_id,
        creatorId: i.creator_id,
        creatorName: i.creator_name,
        creatorEmail: i.creator_email,
        managerEmail: i.manager_email,
        campaign: i.campaign,
        deliverables: i.deliverables,
        reason: i.final_reason ?? i.delivery_problem ?? "needs the manager's decision",
        creatorWords: lastReply?.authored_text ?? null,
        feeUnderDiscussion: fee,
        standardFee: formatInr(i.standard_fee_paise),
        maxFee: formatInr(i.max_fee_paise),
        escalationSubject: esc?.subject ?? null,
        escalationStatus: esc?.status ?? null,
        escalatedAt: (i.closed_at ?? i.updated_at).toISOString(),
      };
    });
  const deliveryAttention = [...msgs, ...runMsgs]
    .filter((m) => m.direction === "OUT" && ["FAILED", "UNKNOWN", "BOUNCED"].includes(m.status))
    .map((m) => ({ inviteId: invs.find((i) => i.id === m.invitation_id)?.invite_id ?? null, kind: m.kind, to: m.to_addr, status: m.status, error: m.last_error }));

  const managerLinks =
    scope === "run"
      ? (await ctx.db.query<{ manager_email: string; token: string }>("select manager_email, token from manager_views where run_id = $1 order by manager_email", [run.id])).rows.map((r) => ({
          manager: r.manager_email,
          token: r.token,
        }))
      : [];

  return {
    scope,
    manager,
    fileName: run.file_name,
    status: run.status,
    receivedAt: run.received_at.toISOString(),
    reminderAt: run.reminder_at.toISOString(),
    cutoffAt: run.cutoff_at.toISOString(),
    deadlineAt: run.deadline_at.toISOString(),
    completedAt: run.completed_at?.toISOString() ?? null,
    now: ctx.clock.now().toISOString(),
    invitationCount: invs.length,
    counts,
    invitations,
    expectedSummary: invs.filter((i) => isTerminal(i.state)).map((i) => summaryLine(i.invite_id, i.state as Outcome, i.accepted_fee_paise)),
    summaries,
    escalations,
    needsDecision,
    managerLinks,
    deliveryAttention,
  };
}
