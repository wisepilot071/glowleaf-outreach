"use client";

import { useEffect, useState } from "react";

interface Status {
  mode: "gmail" | "resend" | "test";
  account: string | null;
  status: "connected" | "needs_reconnect" | "not_connected" | null;
  lastPollAt: string | null;
  healthy: boolean;
}

const RESULT: Record<string, { text: string; tone: string }> = {
  connected: { text: "Gmail connected. Outreach now goes out from that mailbox.", tone: "notice-ok" },
  denied: { text: "That Google account is not allowed to be the sending mailbox.", tone: "notice-error" },
  scopes: { text: "Gmail needs permission to send and read mail. Connect again and allow both.", tone: "notice-error" },
  error: { text: "Gmail could not be connected. Try again.", tone: "notice-error" },
};

/** Shows which mailbox sends the outreach and receives replies. */
export default function MailStatus() {
  const [s, setS] = useState<Status | null>(null);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("gmail");
    if (r && RESULT[r]) setResult(r); // eslint-disable-line react-hooks/set-state-in-effect -- one-time read of the redirect result
    fetch("/api/mail/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((j) => j && setS(j as Status))
      .catch(() => undefined);
  }, []);

  return (
    <div style={{ marginTop: 18 }}>
      {result && (
        <div className={`notice ${RESULT[result].tone} small fade-in`} role="status" style={{ marginBottom: 10 }}>
          {RESULT[result].text}
        </div>
      )}
      {s && (
        <p className="small muted" style={{ margin: 0 }}>
          {s.mode === "gmail" && s.account && s.status === "connected" && (
            <>
              Emails go out from <strong style={{ color: "var(--ink)" }}>{s.account}</strong> (Gmail); creator replies are read from that inbox.
            </>
          )}
          {s.mode === "gmail" && s.status === "needs_reconnect" && (
            <>
              Gmail needs to be reconnected before outreach can continue. <a href="/api/google/connect">Reconnect Gmail</a>
            </>
          )}
          {s.mode === "gmail" && s.status === "not_connected" && (
            <>
              Gmail is not connected yet. <a href="/api/google/connect">Connect Gmail</a>
            </>
          )}
          {s.mode === "resend" && <>Emails are sent through the Glowleaf mail service.</>}
          {s.mode === "test" && <>Test mailbox: emails are recorded, not delivered.</>}
        </p>
      )}
    </div>
  );
}
