import type { Queryable } from "../db/types";
import { assertDecisionAllowed, decide } from "../engine/decide";
import { readReply } from "../engine/interpret";
import {
  renderAgreement,
  renderAnswer,
  renderAnswerTerms,
  renderClarify,
  renderCounterMax,
  renderStepOffer,
  renderOffer,
  renderPoliteDecline,
  renderRightsEscalation,
  type Rendered,
} from "../engine/render";
import { isTerminal, type Decision, type InboundContent, type Observation } from "../engine/types";
import { htmlToText } from "../mail/quoting";
import type { ReceivedEmail } from "../mail/transport";
import { formatInr } from "../money";
import type { Ctx } from "./context";
import {
  briefOf,
  cancelPendingReminder,
  loadInvitation,
  loadRun,
  logEvent,
  mapInvitation,
  mapMessage,
  newId,
  queueMessage,
  replyAddress,
  threadHeaders,
  viewOf,
  type InvitationRow,
  type MessageRow,
  managerReviewUrl,
} from "./store";
import { finalizeRun } from "./finalize";
import { currentStyle } from "./studio";

export type InboundResult =
  | { status: "duplicate"; messageId: string }
  | { status: "processed"; messageId: string; outcome: string };

/** Stores an inbound email exactly once (by provider id), then processes it. */
export async function receiveInbound(ctx: Ctx, email: ReceivedEmail): Promise<InboundResult> {
  const now = ctx.clock.now();
  const id = newId();
  const ins = await ctx.db.query(
    `insert into messages (id, direction, kind, audience, dedupe_key, to_addr, from_addr, subject, body_text, rfc_message_id, in_reply_to,
       references_hdr, provider_id, status, received_at, raw, created_at, thread_ref)
     values ($1,'IN','REPLY','CREATOR',$2,$3,$4,$5,$6,$7,$8,$9,$10,'RECEIVED',$11,$12,$13,$14)
     on conflict (dedupe_key) do nothing returning id`,
    [
      id,
      `in:${email.providerEmailId}`,
      email.to.join(", ").slice(0, 1000),
      email.from,
      email.subject.slice(0, 998),
      (email.text ?? (email.html ? htmlToText(email.html) : "")).slice(0, 100_000),
      email.messageId,
      email.inReplyTo,
      email.references.join(" ") || null,
      email.providerEmailId,
      email.receivedAt,
      JSON.stringify({ headers: email.headers, html: email.html ? email.html.slice(0, 200_000) : null, to: email.to, references: email.references }),
      now,
      email.threadRef ?? null,
    ],
  );
  if (!ins.rows[0]) {
    const existing = await ctx.db.query<{ id: string; processed_at: unknown }>("select id, processed_at from messages where dedupe_key = $1", [`in:${email.providerEmailId}`]);
    const row = existing.rows[0];
    if (row && !row.processed_at) {
      const outcome = await processInboundMessage(ctx, row.id);
      return { status: "processed", messageId: row.id, outcome };
    }
    return { status: "duplicate", messageId: row?.id ?? "" };
  }
  const outcome = await processInboundMessage(ctx, id);
  return { status: "processed", messageId: id, outcome };
}

/** Retries inbound messages whose processing did not finish (crash, timeout). */
export async function processPendingInbound(ctx: Ctx): Promise<number> {
  const r = await ctx.db.query<{ id: string }>("select id from messages where direction = 'IN' and processed_at is null order by seq limit 50");
  for (const row of r.rows) await processInboundMessage(ctx, row.id);
  return r.rows.length;
}

interface Match {
  invitation: InvitationRow | null;
  method: string;
  reason?: string;
}

/**
 * Two addresses reach the same mailbox when they differ only in letter case or a "+tag"
 * (owner+c4@school.edu and owner@school.edu). Mail providers deliver plus addresses to the
 * base mailbox, and Gmail sends the owner's reply from the base address.
 */
export function sameMailbox(a: string, b: string): boolean {
  const norm = (s: string) => {
    const [local, domain] = s.trim().toLowerCase().split("@");
    return domain ? `${local.split("+")[0]}@${domain}` : s.trim().toLowerCase();
  };
  return norm(a) === norm(b);
}

async function matchInvitation(q: Queryable, msg: MessageRow): Promise<Match> {
  const sender = msg.from_addr.toLowerCase();
  const isCreator = (inv: InvitationRow) => sameMailbox(inv.creator_email, sender);
  const recipients = msg.raw?.to ?? msg.to_addr.split(/,\s*/);
  for (const addr of recipients) {
    const m = /^reply\+([A-Za-z0-9_-]{8,})@/i.exec(addr.trim());
    if (!m) continue;
    const r = await q.query("select * from invitations where reply_token = $1", [m[1]]);
    if (!r.rows[0]) continue;
    const inv = mapInvitation(r.rows[0]);
    if (!isCreator(inv)) return { invitation: null, method: "reply-address", reason: `sender ${sender} is not the creator on this thread` };
    return { invitation: inv, method: "reply-address" };
  }
  // Provider conversation (Gmail threadId) recorded when Glowleaf sent into it.
  if (msg.thread_ref) {
    const r = await q.query("select * from invitations where thread_ref = $1", [msg.thread_ref]);
    if (r.rows.length === 1) {
      const inv = mapInvitation(r.rows[0]);
      if (!isCreator(inv)) return { invitation: null, method: "thread", reason: `sender ${sender} is not the creator on this thread` };
      return { invitation: inv, method: "thread" };
    }
  }
  const refs = [msg.in_reply_to, ...(msg.raw?.references ?? [])].filter((x): x is string => Boolean(x));
  if (refs.length) {
    const r = await q.query("select distinct invitation_id from messages where invitation_id is not null and rfc_message_id = any($1::text[])", [refs]);
    const invs = (await Promise.all(r.rows.map((x) => loadInvitation(q, String(x.invitation_id))))).filter((x): x is InvitationRow => Boolean(x) && isCreator(x!));
    if (invs.length === 1) return { invitation: invs[0], method: "references" };
  }
  const bracket = /\[([^\]\r\n]{1,60})\]/.exec(msg.subject);
  if (bracket) {
    const r = await q.query("select * from invitations where invite_id = $1", [bracket[1].trim()]);
    const all = r.rows.map(mapInvitation).filter(isCreator);
    // The same visible ID recurs across uploads: an exact address wins; still ambiguous → ignored.
    const exact = all.filter((i) => i.creator_email === sender);
    const pool = exact.length ? exact : all;
    if (pool.length === 1) return { invitation: pool[0], method: "subject-id" };
    if (pool.length > 1) return { invitation: null, method: "subject-id", reason: `[${bracket[1]}] matches ${pool.length} conversations for this sender` };
  }
  return { invitation: null, method: "none", reason: "no reply address, thread reference or unambiguous invite ID" };
}

function contentOf(msg: MessageRow): InboundContent {
  return { subject: msg.subject, text: msg.body_text, html: msg.raw?.html ?? null, headers: msg.raw?.headers ?? {} };
}

export async function processInboundMessage(ctx: Ctx, messageId: string): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const msgRow = await ctx.db.query("select * from messages where id = $1", [messageId]);
    if (!msgRow.rows[0]) return "missing";
    const msg = mapMessage(msgRow.rows[0]);
    if (msg.processed_at) return "already processed";
    const now = ctx.clock.now();

    const match = await matchInvitation(ctx.db, msg);
    if (!match.invitation) {
      const obs = readReply(contentOf(msg), { currentOfferPaise: null, standardFeePaise: 0, maxFeePaise: 0 });
      const runs = await ctx.db.tx(async (q) => {
        let affected: string[] = [];
        if (obs.optOut) {
          const known = await q.query("select 1 from invitations where creator_email = $1 limit 1", [msg.from_addr]);
          if (known.rows.length) affected = await applyOptOut(q, ctx, msg.from_addr, msg.id, now);
        }
        await q.query("update messages set kind = 'UNMATCHED', status = 'IGNORED', processed_at = $2, authored_text = $3, interpretation = $4, match_method = $5 where id = $1", [
          msg.id, now, obs.authoredText, JSON.stringify({ observation: obs, reason: match.reason }), match.method,
        ]);
        await logEvent(q, now, null, null, "INBOUND_UNMATCHED", `${msg.from_addr}: ${match.reason}${obs.optOut ? " (opt-out honoured)" : ""}`);
        return affected;
      });
      for (const r of runs) await finalizeRun(ctx, r);
      return obs.optOut ? "unmatched opt-out honoured" : "unmatched";
    }

    const inv = match.invitation;
    const run = await loadRun(ctx.db, inv.run_id);
    const icx = { currentOfferPaise: inv.current_offer_paise, standardFeePaise: inv.standard_fee_paise, maxFeePaise: inv.max_fee_paise };

    // Closed thread or finalized report: keep the message, never resume negotiation; still honour opt-outs.
    if (isTerminal(inv.state) || run?.status === "COMPLETE") {
      const obs = readReply(contentOf(msg), icx);
      const runs = await ctx.db.tx(async (q) => {
        const affected = obs.optOut ? await applyOptOut(q, ctx, inv.creator_email, msg.id, now) : [];
        await q.query(
          "update messages set kind = 'LATE_REPLY', status = 'RECEIVED', run_id = $2, invitation_id = $3, processed_at = $4, authored_text = $5, interpretation = $6, match_method = $7 where id = $1",
          [msg.id, inv.run_id, inv.id, now, obs.authoredText, JSON.stringify({ observation: obs, note: "received after the invitation closed" }), match.method],
        );
        await logEvent(q, now, inv.run_id, inv.id, "LATE_REPLY", `Reply after the invitation closed (${inv.state}); preserved, no negotiation${obs.optOut ? "; opt-out honoured" : ""}`);
        return affected;
      });
      for (const r of runs) await finalizeRun(ctx, r);
      return obs.optOut ? "late opt-out honoured" : "late reply preserved";
    }

    let obs: Observation;
    try {
      obs = await ctx.interpreter.interpret(contentOf(msg), icx);
    } catch {
      obs = readReply(contentOf(msg), icx);
      obs.notes.push("primary interpreter failed; rules used");
    }
    const view = viewOf(inv);
    let decision = decide(view, obs);

    const outcome = await ctx.db.tx(async (q) => {
      const locked = await loadInvitation(q, inv.id, true);
      if (!locked || locked.version !== inv.version) return "retry" as const;
      if (decisionSendsCreatorMail(decision)) {
        const sentCount = await q.query("select count(*)::int as c from messages where invitation_id = $1 and direction = 'OUT' and audience = 'CREATOR' and status <> 'CANCELLED'", [inv.id]);
        if (Number(sentCount.rows[0].c) >= ctx.config.maxCreatorEmailsPerInvitation) {
          decision = { type: "ESCALATE", topics: [], quote: obs.authoredText.slice(0, 600), feeUnderDiscussionPaise: inv.current_offer_paise };
        }
      }
      assertDecisionAllowed(view, decision);
      const affected = await applyDecision(q, ctx, locked, msg, obs, decision, match.method, now);
      return { decision: decision.type, affected };
    });
    if (outcome === "retry") continue;
    for (const r of new Set([inv.run_id, ...outcome.affected])) await finalizeRun(ctx, r);
    return outcome.decision;
  }
  return "gave up after concurrent updates";
}

function decisionSendsCreatorMail(d: Decision): boolean {
  return ["OFFER", "STEP_OFFER", "COUNTER_MAX", "CLARIFY", "ANSWER", "ANSWER_TERMS"].includes(d.type);
}

const RIGHTS_LABEL = { EXCLUSIVITY: "exclusivity", AD_USAGE: "paid ad usage" } as const;

async function applyDecision(
  q: Queryable,
  ctx: Ctx,
  inv: InvitationRow,
  msg: MessageRow,
  obs: Observation,
  d: Decision,
  matchMethod: string,
  now: Date,
): Promise<string[]> {
  const brief = briefOf(inv);
  const style = await currentStyle(q, ctx);
  const sig = style.sig;
  const thread = await threadHeaders(q, inv.id);
  // Include this message in the thread headers.
  const inReplyTo = msg.rfc_message_id ?? thread.inReplyTo;
  const references = [thread.references, msg.rfc_message_id].filter(Boolean).join(" ") || null;

  const toCreator = async (kind: string, r: Rendered, offerPaise: number | null = null) =>
    queueMessage(
      q,
      ctx,
      {
        runId: inv.run_id,
        invitationId: inv.id,
        kind,
        audience: "CREATOR",
        dedupeKey: `reply:${msg.id}`,
        to: inv.creator_email,
        replyTo: replyAddress(ctx, inv),
        subject: r.subject,
        body: r.body,
        inReplyTo,
        references,
        offerPaise,
        capPaise: inv.max_fee_paise,
        styleVersion: style.version,
      },
      now,
    );

  const markMessage = async (kind = "REPLY") =>
    q.query("update messages set kind = $2, run_id = $3, invitation_id = $4, processed_at = $5, authored_text = $6, interpretation = $7, match_method = $8 where id = $1", [
      msg.id, kind, inv.run_id, inv.id, now, obs.authoredText, JSON.stringify({ observation: obs, decision: d }), matchMethod,
    ]);

  const update = async (fields: Record<string, unknown>, lastAction: string) => {
    const keys = Object.keys(fields);
    const sets = keys.map((k, i) => `${k} = $${i + 2}`);
    await q.query(
      `update invitations set ${[...sets, `last_action = $${keys.length + 2}`, `updated_at = $${keys.length + 3}`, "version = version + 1"].join(", ")} where id = $1`,
      [inv.id, ...keys.map((k) => fields[k]), lastAction, now],
    );
  };

  const replied = { creator_replied: true };
  let affectedRuns: string[] = [];

  switch (d.type) {
    case "OPT_OUT": {
      await markMessage();
      affectedRuns = await applyOptOut(q, ctx, inv.creator_email, msg.id, now);
      await logEvent(q, now, inv.run_id, inv.id, "OPT_OUT", "Creator asked not to be emailed again; all future contact suppressed, no acknowledgement sent");
      break;
    }
    case "IGNORE_AUTO_REPLY": {
      await markMessage("AUTO_REPLY");
      await logEvent(q, now, inv.run_id, inv.id, "AUTO_REPLY", "Automated reply ignored; it does not count as a response");
      break;
    }
    case "IGNORE_EMPTY": {
      await markMessage("EMPTY_REPLY");
      await logEvent(q, now, inv.run_id, inv.id, "EMPTY_REPLY", "Reply contained no new text (only quoted history); ignored, no allowance used");
      break;
    }
    case "ESCALATE": {
      await markMessage();
      const isRights = d.topics.length > 0;
      const reason = isRights
        ? `rights question: ${d.topics.map((t) => RIGHTS_LABEL[t]).join(" and ")}`
        : `conversation reached ${ctx.config.maxCreatorEmailsPerInvitation} automated emails without agreement`;
      await update({ ...replied, state: "ESCALATED", final_reason: reason, closed_at: now }, `Escalated to manager: ${reason}`);
      await cancelPendingReminder(q, inv.id, now, "escalated");
      const r = renderRightsEscalation({
        brief,
        creatorId: inv.creator_id,
        creatorEmail: inv.creator_email,
        feeUnderDiscussion: d.feeUnderDiscussionPaise,
        standardFee: inv.standard_fee_paise,
        maxFee: inv.max_fee_paise,
        creatorWords: d.quote || obs.authoredText,
        topics: isRights ? d.topics : [],
        reviewUrl: await managerReviewUrl(q, ctx, inv.run_id, inv.manager_email),
      });
      if (!isRights) {
        r.body = r.body
          .replace(/^A creator has asked about [^\n]*\n/, `This negotiation reached the automatic limit of ${ctx.config.maxCreatorEmailsPerInvitation} emails without agreement. Nothing has been agreed and automated negotiation has stopped.\n`)
          .replace(/Decision needed: [^\n]*$/, `Decision needed: whether to continue with this creator. Please reply to them directly at ${inv.creator_email}.`);
      }
      await queueMessage(q, ctx, { runId: inv.run_id, invitationId: inv.id, kind: "ESCALATION", audience: "MANAGER", dedupeKey: `escalation:${inv.id}`, to: inv.manager_email, subject: r.subject, body: r.body }, now);
      await logEvent(q, now, inv.run_id, inv.id, "ESCALATED", `${reason}; escalation email queued to ${inv.manager_email}`);
      break;
    }
    case "DECLINE": {
      await markMessage();
      await update({ ...replied, state: "DECLINED", final_reason: d.reason, closed_at: now }, "Creator declined this campaign");
      await cancelPendingReminder(q, inv.id, now, "declined");
      await logEvent(q, now, inv.run_id, inv.id, "DECLINED", d.reason);
      break;
    }
    case "CONFIRM": {
      await markMessage();
      await update(
        {
          ...replied,
          state: "CONFIRMED",
          accepted_fee_paise: d.feePaise,
          acceptance_message_id: msg.id,
          acceptance_evidence: d.evidence.slice(0, 2000),
          final_reason: d.basis === "ACCEPTED_OFFER" ? "accepted the offer" : "committed to the deliverables for an exact fee",
          closed_at: now,
        },
        `Confirmed at ${formatInr(d.feePaise)}`,
      );
      await cancelPendingReminder(q, inv.id, now, "confirmed");
      await toCreator("AGREEMENT", renderAgreement(brief, d.feePaise, sig));
      await logEvent(q, now, inv.run_id, inv.id, "CONFIRMED", `${formatInr(d.feePaise)} — creator wrote: "${d.evidence.slice(0, 300)}"`);
      break;
    }
    case "OFFER": {
      await markMessage();
      const id = await toCreator("OFFER", renderOffer(brief, d.feePaise, sig), d.feePaise);
      await update({ ...replied, state: "AWAITING_OFFER_ACCEPTANCE", current_offer_paise: d.feePaise, current_offer_message_id: id }, `Offered ${formatInr(d.feePaise)}; waiting for a yes`);
      await cancelPendingReminder(q, inv.id, now, "creator replied");
      await logEvent(q, now, inv.run_id, inv.id, "OFFER", `Offered ${formatInr(d.feePaise)} (${d.reason})`);
      break;
    }
    case "STEP_OFFER": {
      await markMessage();
      const id = await toCreator("STEP_OFFER", renderStepOffer(brief, d.feePaise, d.step, sig, d.askedPaise), d.feePaise);
      const asked = d.askedPaise != null ? `Asked ${formatInr(d.askedPaise)}` : "Turned down the offer";
      await update(
        { ...replied, state: "AWAITING_COUNTER_RESPONSE", current_offer_paise: d.feePaise, current_offer_message_id: id, step_offers_used: d.step },
        `${asked}; raised the offer to ${formatInr(d.feePaise)} (step ${d.step} of 2 before the maximum)`,
      );
      await cancelPendingReminder(q, inv.id, now, "creator replied");
      await logEvent(q, now, inv.run_id, inv.id, "STEP_OFFER", `${asked}; step ${d.step} counter-offer ${formatInr(d.feePaise)} (maximum ${formatInr(inv.max_fee_paise)} not yet offered)`);
      break;
    }
    case "COUNTER_MAX": {
      await markMessage();
      const id = await toCreator("COUNTER_MAX", renderCounterMax(brief, d.feePaise, sig, d.askedPaise, d.gap), d.feePaise);
      const asked = d.askedPaise != null ? `Asked ${formatInr(d.askedPaise)}` : "Turned down the step offers";
      const why = d.gap === "CLOSE" ? "small gap, maximum offered straight away" : d.gap === "AFTER_STEPS" ? "after step offers" : "large gap, maximum offered straight away";
      await update(
        { ...replied, state: "AWAITING_COUNTER_RESPONSE", current_offer_paise: d.feePaise, current_offer_message_id: id, counter_used: true },
        `${asked}; offered the maximum ${formatInr(d.feePaise)} once (${why})`,
      );
      await cancelPendingReminder(q, inv.id, now, "creator replied");
      await logEvent(q, now, inv.run_id, inv.id, "COUNTER_MAX", `${asked}${d.askedPaise != null ? " (above the maximum)" : ""}; offered the maximum ${formatInr(d.feePaise)} (${why})`);
      break;
    }
    case "POLITE_DECLINE": {
      await markMessage();
      await update({ ...replied, state: "DECLINED", final_reason: d.reason, closed_at: now }, "Politely declined: creator wants more than the maximum");
      await cancelPendingReminder(q, inv.id, now, "declined");
      await toCreator("POLITE_DECLINE", renderPoliteDecline(brief, inv.max_fee_paise, sig));
      await logEvent(q, now, inv.run_id, inv.id, "DECLINED", d.reason);
      break;
    }
    case "CLARIFY": {
      await markMessage();
      const fee = inv.current_offer_paise ?? inv.standard_fee_paise;
      await toCreator("CLARIFY", renderClarify(brief, fee, d.reason, sig), fee);
      await update({ ...replied, state: "AWAITING_CLARIFICATION", clarification_used: true }, `Asked for clarification (${d.reason})`);
      await cancelPendingReminder(q, inv.id, now, "creator replied");
      await logEvent(q, now, inv.run_id, inv.id, "CLARIFY", d.reason);
      break;
    }
    case "DECLINE_UNCLEAR": {
      await markMessage();
      await update({ ...replied, state: "DECLINED", final_reason: d.reason, closed_at: now }, "Closed as declined: still unclear after one clarification");
      await cancelPendingReminder(q, inv.id, now, "declined");
      await logEvent(q, now, inv.run_id, inv.id, "DECLINED", d.reason);
      break;
    }
    case "ANSWER":
    case "ANSWER_TERMS": {
      await markMessage();
      const fee = inv.current_offer_paise ?? inv.standard_fee_paise;
      const r = d.type === "ANSWER" ? renderAnswer(brief, fee, d.topic, sig) : renderAnswerTerms(brief, fee, d.topics, sig);
      await toCreator("ANSWER", r, fee);
      const nextState = inv.state === "AWAITING_FIRST_REPLY" || inv.state === "QUEUED" ? "AWAITING_OFFER_ACCEPTANCE" : inv.state;
      await update({ ...replied, state: nextState }, d.type === "ANSWER" ? `Answered a question about the ${d.topic.toLowerCase()} from the brief` : "Restated the brief's terms");
      await cancelPendingReminder(q, inv.id, now, "creator replied");
      await logEvent(q, now, inv.run_id, inv.id, "ANSWER", d.type === "ANSWER" ? `Answered from the brief: ${d.topic}` : "Restated covered terms from the brief");
      break;
    }
  }
  return affectedRuns;
}

/**
 * Persists suppression first, then closes every open invitation for that
 * address (in any run) and cancels queued creator mail. Sends nothing.
 */
export async function applyOptOut(q: Queryable, ctx: Ctx, email: string, sourceMessageId: string | null, now: Date): Promise<string[]> {
  const addr = email.toLowerCase();
  await q.query("insert into suppressions (email, reason, source_message_id, created_at) values ($1, 'creator asked not to be emailed', $2, $3) on conflict (email) do nothing", [
    addr, sourceMessageId, now,
  ]);
  const open = await q.query(
    "select * from invitations where creator_email = $1 and state in ('QUEUED','AWAITING_FIRST_REPLY','AWAITING_OFFER_ACCEPTANCE','AWAITING_COUNTER_RESPONSE','AWAITING_CLARIFICATION') for update",
    [addr],
  );
  const runs = new Set<string>();
  for (const row of open.rows) {
    const inv = mapInvitation(row);
    const run = await loadRun(q, inv.run_id);
    if (run?.status === "COMPLETE") continue;
    await q.query(
      "update invitations set state = 'DECLINED', final_reason = 'opted out', closed_at = $2, creator_replied = true, last_action = 'Creator opted out; no further contact', updated_at = $2, version = version + 1 where id = $1",
      [inv.id, now],
    );
    await cancelPendingReminder(q, inv.id, now, "opted out");
    await logEvent(q, now, inv.run_id, inv.id, "OPTED_OUT", "Closed as DECLINED (opted out)");
    runs.add(inv.run_id);
  }
  await q.query(
    "update messages set status = 'CANCELLED', last_error = 'creator opted out' where direction = 'OUT' and audience = 'CREATOR' and lower(to_addr) = $1 and status = 'QUEUED'",
    [addr],
  );
  return [...runs];
}
