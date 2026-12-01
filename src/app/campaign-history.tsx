"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import GoldIcon from "./gold-icon";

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
}

const WHEN = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Every campaign uploaded so far, newest first, each linking to its live report. */
export default function CampaignHistory() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/runs", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setRuns(((await res.json()) as { runs: RunSummary[] }).runs);
    } catch {
      setError("Couldn't load the campaign history. Press Refresh to try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial fetch
  }, [load]);

  return (
    <section className="history rise" style={{ ["--d" as string]: "480ms" }} aria-labelledby="history-title">
      <div className="history-head">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h2 id="history-title">
            Campaign <em>history</em>
          </h2>
          <p>Every roster you have uploaded, with live outcomes. Open one to read each conversation.</p>
        </div>
        <div className="history-actions">
          <Link href="/manager" className="btn btn-ghost btn-small">
            Manager home
          </Link>
          <Link href="/studio" className="btn btn-ghost btn-small">
            Sent emails &amp; writing studio
          </Link>
          <button type="button" className={`btn btn-gold btn-small${busy ? " is-busy" : ""}`} onClick={() => void load()} disabled={busy} aria-label="Refresh campaign history">
            <GoldIcon />
            {busy ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && (
        <div className="notice notice-error small" role="alert" style={{ marginTop: 16 }}>
          {error}
        </div>
      )}
      {runs && runs.length === 0 && <p className="history-empty">No campaigns yet. Upload a roster above to start the first one.</p>}
      {runs && runs.length > 0 && (
        <ul className="history-list">
          {runs.map((r) => (
            <li key={r.token}>
              <Link href={`/runs/${r.token}`} className="history-item">
                <span style={{ minWidth: 0 }}>
                  <span className="history-file" style={{ display: "block" }}>
                    {r.fileName}
                  </span>
                  <span className="history-when" style={{ display: "block" }}>
                    {WHEN.format(new Date(r.receivedAt))} IST · {r.invitations} invitation{r.invitations === 1 ? "" : "s"} · {r.emailsSent} email{r.emailsSent === 1 ? "" : "s"} sent
                  </span>
                </span>
                <span className="history-tally" aria-label="Outcomes">
                  {r.confirmed > 0 && <span className="pill pill-confirmed">{r.confirmed} confirmed</span>}
                  {r.declined > 0 && <span className="pill pill-declined">{r.declined} declined</span>}
                  {r.noResponse > 0 && <span className="pill pill-no_response">{r.noResponse} no response</span>}
                  {r.escalated > 0 && <span className="pill pill-escalated">{r.escalated} escalated · needs your decision</span>}
                  {r.open > 0 && <span className="pill pill-open">{r.open} in progress</span>}
                </span>
                <span className="history-open">{r.status === "COMPLETE" ? "Report sent →" : "Open live run →"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
