"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { InvitationView, RunView, ThreadEntry } from "@/server/service/view";

type Data = RunView & {
  mailMode: "gmail" | "resend" | "test";
  testControls: boolean;
  inbox?: { polled: boolean; lastCheck: string | null; intervalMin: number };
};

const IST_TIME = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const IST_FULL = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function deadlineText(ymd: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ymd;
}

const STATE_LABEL: Record<string, string> = {
  QUEUED: "Sending invitation",
  AWAITING_FIRST_REPLY: "Waiting for reply",
  AWAITING_OFFER_ACCEPTANCE: "Offer sent",
  AWAITING_COUNTER_RESPONSE: "Max offer sent",
  AWAITING_CLARIFICATION: "Clarifying",
  CONFIRMED: "Confirmed",
  DECLINED: "Declined",
  NO_RESPONSE: "No response",
  ESCALATED: "Escalated",
};

function pillClass(state: string) {
  if (["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"].includes(state)) return `pill pill-${state.toLowerCase()}`;
  return "pill pill-open";
}

const KIND_LABEL: Record<string, string> = {
  OPENING: "Invitation",
  REMINDER: "Reminder",
  OFFER: "Offer",
  COUNTER_MAX: "Maximum offer",
  CLARIFY: "Clarification",
  ANSWER: "Answer from brief",
  AGREEMENT: "Agreement",
  POLITE_DECLINE: "Polite decline",
  ESCALATION: "Escalation to manager",
  REPLY: "Creator reply",
  LATE_REPLY: "Late reply (after close)",
  AUTO_REPLY: "Automatic reply (ignored)",
  EMPTY_REPLY: "Empty reply (ignored)",
};

const STATUS_LABEL: Record<string, string> = {
  QUEUED: "queued",
  SENDING: "sending",
  SENT: "accepted by mail provider",
  DELIVERED: "delivered",
  FAILED: "failed",
  UNKNOWN: "delivery unknown",
  BOUNCED: "bounced",
  CANCELLED: "not sent",
  RECEIVED: "received",
};

function summaryState(status: string): { label: string; tone: string } {
  if (status === "DELIVERED") return { label: "Delivered to manager", tone: "notice-ok" };
  if (status === "SENT") return { label: "Sent to manager", tone: "notice-ok" };
  if (["FAILED", "UNKNOWN", "BOUNCED"].includes(status)) return { label: "Delivery needs attention", tone: "notice-error" };
  return { label: "Summary queued", tone: "notice-info" };
}

function Entry({ e }: { e: ThreadEntry }) {
  const time = IST_TIME.format(new Date(e.at));
  if (e.direction === "EVENT") {
    return (
      <div className="entry">
        <span className="entry-time">{time}</span>
        <div className="bubble event">
          <span className="tag">{e.kind.replace(/_/g, " ").toLowerCase()}</span> · {e.detail}
        </div>
      </div>
    );
  }
  const cls = e.direction === "IN" ? "bubble in" : e.audience === "MANAGER" ? "bubble mgr" : "bubble";
  return (
    <div className="entry">
      <span className="entry-time">{time}</span>
      <div className={cls}>
        <div className="bubble-head">
          <span className="tag">{KIND_LABEL[e.kind] ?? e.kind}</span>
          <span>{e.direction === "IN" ? "from creator" : e.audience === "MANAGER" ? "to manager" : "to creator"}</span>
          {e.status && <span>· {STATUS_LABEL[e.status] ?? e.status.toLowerCase()}</span>}
        </div>
        {e.subject && e.direction === "OUT" && <div className="mono small" style={{ marginBottom: 4 }}>{e.subject}</div>}
        <div className="bubble-body">{e.body}</div>
        {e.error && e.status !== "SENT" && <div className="small" style={{ color: "var(--clay-ink)", marginTop: 6 }}>{e.error}</div>}
      </div>
    </div>
  );
}

function Row({ inv, flash }: { inv: InvitationView; flash: boolean }) {
  const [open, setOpen] = useState(false);
  const id = `thread-${inv.inviteId}`;
  return (
    <Fragment>
      <tr className={`row-main${flash ? " flash" : ""}`}>
        <td>
          <button type="button" className="expand-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
            <span className="chev" aria-hidden="true">›</span>
            {inv.inviteId}
            <span className="sr-only">{open ? "hide" : "show"} conversation</span>
          </button>
        </td>
        <td>
          <div style={{ fontWeight: 600 }}>{inv.creatorName}</div>
          <div className="muted tiny">{inv.creatorId}</div>
        </td>
        <td>
          <div>{inv.campaign}</div>
          <div className="muted tiny">
            {inv.deliverables} · by {deadlineText(inv.postDeadline)}
          </div>
        </td>
        <td className="small" style={{ minWidth: 200 }}>
          {inv.lastAction}
          {inv.deliveryProblem && <div style={{ color: "var(--clay-ink)", marginTop: 4 }}>Delivery: {inv.deliveryProblem}</div>}
        </td>
        <td>
          <span className={pillClass(inv.state)}>{STATE_LABEL[inv.state] ?? inv.state}</span>
          {inv.terminal && inv.finalReason && <div className="muted tiny" style={{ marginTop: 4 }}>{inv.finalReason}</div>}
        </td>
        <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{inv.acceptedFee ?? <span className="muted">—</span>}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} id={id} style={{ paddingTop: 0 }}>
            <div className="thread">
              <div className="small muted">
                Standard {inv.standardFee} · approved maximum {inv.maxFee}
                {inv.currentOffer && !inv.terminal ? ` · current offer ${inv.currentOffer}` : ""} · {inv.creatorEmail}
              </div>
              {inv.thread.map((e, i) => (
                <Entry key={i} e={e} />
              ))}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function CheckNow({ data, token, onDone }: { data: Data; token: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(token)}/check`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setMsg(j.error ?? "Could not check right now.");
      else if (j.error) setMsg(`Inbox check failed: ${j.error}`);
      else {
        const parts = [
          j.newReplies ? `${j.newReplies} new repl${j.newReplies === 1 ? "y" : "ies"} read` : "no new replies",
          j.bounces ? `${j.bounces} bounce${j.bounces === 1 ? "" : "s"}` : null,
          j.sent ? `${j.sent} email${j.sent === 1 ? "" : "s"} sent` : null,
        ].filter(Boolean);
        setMsg(`Checked at ${IST_TIME.format(new Date(j.checkedAt))}: ${parts.join(", ")}.`);
      }
    } catch {
      setMsg("Could not reach the server.");
    } finally {
      setBusy(false);
      onDone();
    }
  }
  const inbox = data.inbox;
  const auto = inbox?.polled
    ? `Inbox checked automatically every ${inbox.intervalMin} min and before each reminder or cutoff${inbox.lastCheck ? ` · last check ${IST_TIME.format(new Date(inbox.lastCheck))}` : ""}.`
    : "Replies are processed as they arrive.";
  return (
    <div className="row-gap section" style={{ marginTop: 14 }}>
      <button type="button" className="btn btn-quiet btn-small" onClick={run} disabled={busy} aria-describedby="check-help">
        {busy ? "Checking inbox…" : "Check for replies now"}
      </button>
      <span id="check-help" className="muted small" role="status">
        {msg ?? auto}
      </span>
    </div>
  );
}

function TestControls({ data, token, onDone }: { data: Data; token: string; onDone: () => void }) {
  const [inviteId, setInviteId] = useState(data.invitations.find((i) => !i.terminal)?.inviteId ?? data.invitations[0]?.inviteId ?? "");
  const [text, setText] = useState("Yes, happy to take this on!");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function call(url: string, body: unknown) {
    setBusy(true);
    setMsg(null);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? (j.result ? `Reply delivered → ${j.result.outcome ?? j.result.status}` : `Clock now ${IST_FULL.format(new Date(j.now))}`) : j.error ?? "failed");
    onDone();
  }
  return (
    <section className="testbar section" aria-labelledby="test-title">
      <h3 id="test-title">Test mode controls</h3>
      <p className="small muted" style={{ margin: "4px 0 12px" }}>
        Local only. Simulated replies go through the same inbound path as real email; the clock shifts the app&rsquo;s time.
      </p>
      <div className="cards-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            call("/api/test/reply", { runToken: token, inviteId, text });
          }}
        >
          <div className="field">
            <label htmlFor="sim-inv">Reply as creator of</label>
            <select id="sim-inv" value={inviteId} onChange={(e) => setInviteId(e.target.value)}>
              {data.invitations.map((i) => (
                <option key={i.inviteId} value={i.inviteId}>
                  {i.inviteId} · {i.creatorName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="sim-text">Email text</label>
            <textarea id="sim-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <button className="btn btn-quiet btn-small" disabled={busy}>
            Deliver simulated reply
          </button>
        </form>
        <div>
          <div className="field">
            <span style={{ fontSize: 13, fontWeight: 600 }}>Move the clock forward</span>
          </div>
          <div className="row-gap">
            {[15, 45, 105].map((m) => (
              <button key={m} type="button" className="btn btn-quiet btn-small" disabled={busy} onClick={() => call("/api/test/clock", { advanceMinutes: m })}>
                +{m} min
              </button>
            ))}
            <button type="button" className="btn btn-quiet btn-small" disabled={busy} onClick={() => call("/api/test/clock", { reset: true })}>
              Reset clock
            </button>
          </div>
        </div>
      </div>
      {msg && (
        <p className="small" role="status" style={{ marginBottom: 0 }}>
          {msg}
        </p>
      )}
    </section>
  );
}

export default function RunDashboard({ token }: { token: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const versions = useRef<Map<string, number>>(new Map());
  const headingRef = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(token)}`, { cache: "no-store" });
      if (res.status === 404) {
        setError("There is no campaign run at this link. Check that you copied the whole address.");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as Data;
      const changed = new Set<string>();
      for (const i of d.invitations) {
        const prev = versions.current.get(i.inviteId);
        if (prev !== undefined && prev !== i.version) changed.add(i.inviteId);
        versions.current.set(i.inviteId, i.version);
      }
      setData(d);
      setError(null);
      if (changed.size) {
        setFlash(changed);
        setTimeout(() => setFlash(new Set()), 1700);
      }
    } catch {
      setError("Couldn't refresh just now. The campaign keeps running on the server; this page will retry.");
    }
  }, [token]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial fetch from an external system
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 5000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (data) headingRef.current?.focus();
    // focus once when the run first renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(data)]);

  if (!data) {
    return error ? (
      <div className="surface pad notice-error" role="alert">
        <h1 style={{ fontSize: 28 }}>Run not found</h1>
        <p>{error}</p>
        <Link href="/" className="btn btn-primary">
          Upload a roster
        </Link>
      </div>
    ) : (
      <div className="surface pad" aria-busy="true" aria-label="Loading campaign run">
        <div className="skeleton" style={{ width: "40%", height: 28 }} />
        <div className="skeleton" style={{ width: "70%", marginTop: 16 }} />
        <div className="skeleton" style={{ width: "55%", marginTop: 10 }} />
      </div>
    );
  }

  const done = data.invitations.filter((i) => i.terminal).length;
  const pct = data.invitationCount ? Math.round((done / data.invitationCount) * 100) : 0;
  const complete = data.status === "COMPLETE";
  const counts = (["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const).map((s) => [s, data.counts[s] ?? 0] as const);
  const openCount = data.invitationCount - done;

  return (
    <div className="fade-in">
      <div className="section-head">
        <div>
          <p className="brand-sub" style={{ margin: 0 }}>
            {data.scope === "manager" ? `Your invitations · ${data.manager}` : "Campaign run"}
          </p>
          <h1 ref={headingRef} tabIndex={-1} style={{ fontSize: "clamp(26px, 4vw, 38px)", outline: "none" }}>
            {complete ? "Every creator is accounted for." : "Outreach in progress"}
          </h1>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            {data.fileName} · bookmark this page to come back to this run
          </p>
        </div>
        <span className={complete ? "pill pill-confirmed" : "pill pill-open"} style={{ fontSize: 13 }}>
          {complete ? "Complete" : "Running"}
        </span>
      </div>

      {data.mailMode === "test" && (
        <div className="notice notice-info small section" style={{ marginTop: 16 }}>
          Test mailbox: emails are recorded on this page but not delivered to real inboxes.
        </div>
      )}
      {error && (
        <div className="notice notice-warn small" style={{ marginTop: 12 }} role="status">
          {error}
        </div>
      )}

      {data.scope === "run" && data.status !== "COMPLETE" && <CheckNow data={data} token={token} onDone={load} />}

      <div className="stats">
        <div className="surface stat">
          <div className="stat-label">Uploaded</div>
          <div className="stat-value">{IST_TIME.format(new Date(data.receivedAt))}</div>
          <div className="muted tiny">{IST_FULL.format(new Date(data.receivedAt))} IST</div>
        </div>
        <div className="surface stat">
          <div className="stat-label">Report due by</div>
          <div className="stat-value">{IST_TIME.format(new Date(data.deadlineAt))}</div>
          <div className="muted tiny">reminder {IST_TIME.format(new Date(data.reminderAt))} · cutoff {IST_TIME.format(new Date(data.cutoffAt))}</div>
        </div>
        <div className="surface stat">
          <div className="stat-label">Invitations</div>
          <div className="stat-value">{data.invitationCount}</div>
          <div className="muted tiny">{openCount ? `${openCount} still open` : "none open"}</div>
        </div>
        <div className="surface stat">
          <div className="stat-label">Accounted for</div>
          <div className="stat-value">
            {done} / {data.invitationCount}
          </div>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Invitations with an outcome">
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      <div className="legend" aria-label="Outcomes so far">
        {counts.map(([s, n]) => (
          <span key={s} className={pillClass(s)}>
            {STATE_LABEL[s]} {n}
          </span>
        ))}
        {openCount > 0 && <span className="pill pill-open">Open {openCount}</span>}
      </div>

      {complete && data.summaries.length > 0 && (
        <section className="section" aria-labelledby="summary-title">
          <div className="section-head">
            <h2 id="summary-title">Creator outreach summary</h2>
            {data.completedAt && <span className="muted small">all outcomes in at {IST_FULL.format(new Date(data.completedAt))} IST</span>}
          </div>
          <div className="cards-2" style={{ marginTop: 10 }}>
            {data.summaries.map((s) => {
              const st = summaryState(s.status);
              return (
                <div key={s.manager} className="surface pad" style={{ padding: 18 }}>
                  <div className={`notice ${st.tone} small`} role="status">
                    <strong>{st.label}</strong> · {s.manager}
                    {s.sentAt && <> · {IST_FULL.format(new Date(s.sentAt))} IST</>}
                    {s.error && st.tone === "notice-error" && <div style={{ marginTop: 4 }}>{s.error}</div>}
                  </div>
                  <div className="mono small muted" style={{ marginTop: 10 }}>
                    Subject: {s.subject}
                  </div>
                  <pre className="summary">{s.body}</pre>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {data.deliveryAttention.length > 0 && (
        <section className="section notice notice-error" aria-labelledby="attention-title">
          <h3 id="attention-title" style={{ color: "var(--clay-ink)" }}>
            Delivery needs attention
          </h3>
          <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {data.deliveryAttention.map((d, i) => (
              <li key={i}>
                {d.inviteId ? `${d.inviteId} · ` : ""}
                {KIND_LABEL[d.kind] ?? d.kind} to {d.to}: {STATUS_LABEL[d.status] ?? d.status}
                {d.error ? ` — ${d.error}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section surface pad" aria-labelledby="inv-title">
        <div className="section-head">
          <h2 id="inv-title">Invitations</h2>
          <span className="muted small">Select an invite ID to see the full conversation</span>
        </div>
        {data.invitations.length === 0 ? (
          <p className="muted">No invitations in this view.</p>
        ) : (
          <div className="table-wrap">
            <table className="runs">
              <thead>
                <tr>
                  <th scope="col">Invite</th>
                  <th scope="col">Creator</th>
                  <th scope="col">Campaign</th>
                  <th scope="col">Latest action</th>
                  <th scope="col">Status</th>
                  <th scope="col">Confirmed fee</th>
                </tr>
              </thead>
              <tbody>
                {data.invitations.map((inv) => (
                  <Row key={inv.inviteId} inv={inv} flash={flash.has(inv.inviteId)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data.escalations.length > 0 && (
        <section className="section" aria-labelledby="esc-title">
          <h2 id="esc-title">Escalations sent</h2>
          <ul className="small" style={{ paddingLeft: 18 }}>
            {data.escalations.map((e) => (
              <li key={e.inviteId}>
                <span className="mono">{e.subject}</span> to {e.to} · {STATUS_LABEL[e.status] ?? e.status}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.scope === "run" && data.managerLinks.length > 1 && (
        <section className="section surface pad" aria-labelledby="mgr-title">
          <h2 id="mgr-title">Manager views</h2>
          <p className="small muted">Each link shows only that manager&rsquo;s invitations and summary.</p>
          <ul className="small" style={{ paddingLeft: 18 }}>
            {data.managerLinks.map((m) => (
              <li key={m.token}>
                {m.manager}: <a href={`/runs/${m.token}`}>open view</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.testControls && <TestControls data={data} token={token} onDone={load} />}
    </div>
  );
}
