"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatInr } from "@/server/money";
import GoldIcon from "../gold-icon";

interface RunSummary {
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
  campaigns: string[];
  creators: number;
  committedPaise: number;
  maxBudgetPaise: number;
  deadlineAt: string;
  completedAt: string | null;
}

type Filter = "ALL" | "ACTIVE" | "COMPLETE";

const DAY = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

const SEGMENTS = [
  { key: "confirmed", label: "Confirmed", cls: "seg-confirmed" },
  { key: "escalated", label: "Escalated", cls: "seg-escalated" },
  { key: "open", label: "In progress", cls: "seg-open" },
  { key: "declined", label: "Declined", cls: "seg-declined" },
  { key: "noResponse", label: "No response", cls: "seg-no_response" },
] as const;

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The manager's home: every campaign uploaded so far as a card with its creators and confirmations. */
export default function ManagerHome() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [hello, setHello] = useState("Welcome back");

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/runs", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setRuns(((await res.json()) as { runs: RunSummary[] }).runs);
    } catch {
      setError("Couldn't load your campaigns. Press Refresh to try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    setHello(greeting()); // eslint-disable-line react-hooks/set-state-in-effect -- client clock only
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const t = { campaigns: 0, creators: 0, confirmed: 0, invitations: 0, committed: 0, escalated: 0, live: 0 };
    for (const r of runs ?? []) {
      t.campaigns += 1;
      t.creators += r.creators;
      t.invitations += r.invitations;
      t.confirmed += r.confirmed;
      t.committed += r.committedPaise;
      t.escalated += r.escalated;
      if (r.status === "ACTIVE") t.live += 1;
    }
    return t;
  }, [runs]);

  const shown = (runs ?? []).filter((r) => filter === "ALL" || r.status === filter);
  const rate = totals.invitations ? Math.round((totals.confirmed / totals.invitations) * 100) : 0;

  return (
    <div className="mgr">
      <header className="mgr-head rise" style={{ ["--d" as string]: "0ms" }}>
        <div>
          <p className="eyebrow">Manager home</p>
          <h1 className="mgr-title">
            {hello}. <em>Here&rsquo;s every campaign.</em>
          </h1>
          <p className="mgr-lede">Each roster you have uploaded, how many creators it reached and how many have confirmed. Open a card for the full conversations.</p>
        </div>
        <div className="history-actions">
          <Link href="/" className="btn btn-primary btn-small">
            + New campaign
          </Link>
          <button type="button" className={`btn btn-gold btn-small${busy ? " is-busy" : ""}`} onClick={() => void load()} disabled={busy} aria-label="Refresh campaigns">
            <GoldIcon />
            {busy ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </header>

      <section className="mgr-tiles rise" style={{ ["--d" as string]: "80ms" }} aria-label="Totals across all campaigns">
        <Tile label="Campaigns" value={runs ? String(totals.campaigns) : "—"} note={runs ? `${totals.live} live now` : " "} />
        <Tile label="Creators invited" value={runs ? String(totals.creators) : "—"} note={runs ? `${totals.invitations} invitation${totals.invitations === 1 ? "" : "s"}` : " "} />
        <Tile label="Confirmed" value={runs ? String(totals.confirmed) : "—"} note={runs ? `${rate}% of invitations` : " "} accent />
        <Tile label="Committed spend" value={runs ? formatInr(totals.committed) : "—"} note="confirmed fees" />
        <Tile label="Needs your decision" value={runs ? String(totals.escalated) : "—"} note="escalated invitations" warn={totals.escalated > 0} />
      </section>

      <div className="mgr-bar rise" style={{ ["--d" as string]: "140ms" }}>
        <h2 className="mgr-h2">
          Campaign <em>cards</em>
        </h2>
        <div className="mgr-filter" role="tablist" aria-label="Filter campaigns">
          {(["ALL", "ACTIVE", "COMPLETE"] as const).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={`mgr-chip${filter === f ? " is-on" : ""}`} onClick={() => setFilter(f)}>
              {f === "ALL" ? "All" : f === "ACTIVE" ? "Live" : "Completed"}
              <span className="mgr-chip-n">{(runs ?? []).filter((r) => f === "ALL" || r.status === f).length}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="notice notice-error small" role="alert" style={{ marginTop: 16 }}>
          {error}
        </div>
      )}

      {!runs && !error && (
        <div className="mgr-grid" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="mgr-card mgr-skeleton" />
          ))}
        </div>
      )}

      {runs && runs.length === 0 && (
        <div className="mgr-empty">
          <p>No campaigns yet.</p>
          <Link href="/" className="btn btn-primary btn-small">
            Upload your first roster
          </Link>
        </div>
      )}
      {runs && runs.length > 0 && shown.length === 0 && <p className="history-empty">No campaigns in this view.</p>}

      {shown.length > 0 && (
        <ul className="mgr-grid">
          {shown.map((r, i) => (
            <li key={r.token} className="rise" style={{ ["--d" as string]: `${180 + i * 50}ms` }}>
              <CampaignCard r={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Tile({ label, value, note, accent, warn }: { label: string; value: string; note: string; accent?: boolean; warn?: boolean }) {
  return (
    <div className={`mgr-tile${accent ? " is-accent" : ""}${warn ? " is-warn" : ""}`}>
      <span className="mgr-tile-label">{label}</span>
      <span className="mgr-tile-value">{value}</span>
      <span className="mgr-tile-note">{note}</span>
    </div>
  );
}

function CampaignCard({ r }: { r: RunSummary }) {
  const total = r.invitations || 1;
  const pct = Math.round((r.confirmed / total) * 100);
  const title = r.campaigns.length ? r.campaigns[0] : r.fileName;
  const more = r.campaigns.length > 1 ? r.campaigns.length - 1 : 0;
  const live = r.status === "ACTIVE";
  const received = new Date(r.receivedAt);

  return (
    <Link href={`/runs/${r.token}`} className="mgr-card" aria-label={`${title}: ${r.confirmed} of ${r.invitations} confirmed. Open campaign.`}>
      <div className="mgr-card-top">
        <span className={`mgr-status ${live ? "is-live" : "is-done"}`}>{live ? "Live" : "Report sent"}</span>
        <span className="mgr-date">
          {DAY.format(received)} · {TIME.format(received)} IST
        </span>
      </div>

      <h3 className="mgr-card-title">
        {title}
        {more > 0 && <span className="mgr-more"> +{more} more</span>}
      </h3>
      <p className="mgr-file" title={r.fileName}>
        {r.fileName}
      </p>

      <div className="mgr-figures">
        <div className="mgr-ring" style={{ ["--p" as string]: `${pct}` }} role="img" aria-label={`${pct}% confirmed`}>
          <span>{pct}%</span>
        </div>
        <dl className="mgr-counts">
          <div>
            <dt>Creators</dt>
            <dd>{r.creators}</dd>
          </div>
          <div className="is-ok">
            <dt>Confirmed</dt>
            <dd>
              {r.confirmed}
              <small> / {r.invitations}</small>
            </dd>
          </div>
        </dl>
      </div>

      <div className="mgr-seg" aria-hidden="true">
        {SEGMENTS.map((s) => {
          const n = r[s.key];
          return n > 0 ? <span key={s.key} className={s.cls} style={{ flexGrow: n }} /> : null;
        })}
      </div>
      <ul className="mgr-legend" aria-label="Outcomes">
        {SEGMENTS.map((s) =>
          r[s.key] > 0 ? (
            <li key={s.key}>
              <span className={`dot ${s.cls}`} aria-hidden="true" />
              {r[s.key]} {s.label.toLowerCase()}
            </li>
          ) : null,
        )}
      </ul>

      {r.escalated > 0 && (
        <p className="mgr-alert">
          {r.escalated} invitation{r.escalated === 1 ? "" : "s"} need{r.escalated === 1 ? "s" : ""} your decision
        </p>
      )}

      <div className="mgr-card-foot">
        <span>
          <strong>{formatInr(r.committedPaise)}</strong> committed
          <span className="mgr-of"> of {formatInr(r.maxBudgetPaise)} max</span>
        </span>
        <span className="mgr-open">{live ? "Open live run →" : "View report →"}</span>
      </div>
    </Link>
  );
}
