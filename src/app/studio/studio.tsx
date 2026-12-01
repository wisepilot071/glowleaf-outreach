"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  renderAgreement,
  renderAnswer,
  renderClarify,
  renderCounterMax,
  renderOffer,
  renderOpening,
  renderPoliteDecline,
  renderReminder,
  renderStepOffer,
  type Rendered,
  type Signature,
} from "@/server/engine/render";
import { CREATOR_EMAIL_KINDS, EMAIL_KIND_LABEL, normaliseStyle, type CreatorEmailKind, type StyleSettings } from "@/server/engine/style";
import type { Brief } from "@/server/engine/types";
import type { FeedbackItem, SentEmail, StyleVersion } from "@/server/service/studio";
import GoldIcon from "../gold-icon";

interface StudioData {
  style: { version: number; settings: StyleSettings; brandName: string; defaultSignOff: string; defaults: { greeting: string; closingNudge: string; valediction: string } };
  versions: StyleVersion[];
  feedback: FeedbackItem[];
  emails: SentEmail[];
}

type Tab = "sent" | "writing" | "versions";

const WHEN = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const R = (rupees: number) => rupees * 100;

/** Sample invitation used only for the live preview. */
const SAMPLE: Brief = {
  inviteId: "INV-001",
  creatorName: "Riya Kapoor",
  niche: "Skincare",
  campaign: "Glow Serum Launch",
  deliverables: "1 Reel and 2 Stories",
  postDeadline: "2026-12-15",
  product: null,
  brief: null,
  exclusivityTerms: null,
  usageTerms: null,
};

function preview(kind: CreatorEmailKind, sig: Signature): Rendered {
  switch (kind) {
    case "OPENING":
      return renderOpening(SAMPLE, R(10000), sig);
    case "REMINDER":
      return renderReminder(SAMPLE, R(10000), sig);
    case "OFFER":
      return renderOffer(SAMPLE, R(12000), sig);
    case "STEP_OFFER":
      return renderStepOffer(SAMPLE, R(12000), 1, sig, R(18000));
    case "COUNTER_MAX":
      return renderCounterMax(SAMPLE, R(14000), sig, R(15000), "CLOSE");
    case "CLARIFY":
      return renderClarify(SAMPLE, R(10000), "the reply is non-committal", sig);
    case "ANSWER":
      return renderAnswer(SAMPLE, R(10000), "DEADLINE", sig);
    case "AGREEMENT":
      return renderAgreement(SAMPLE, R(12000), sig);
    case "POLITE_DECLINE":
      return renderPoliteDecline(SAMPLE, R(14000), sig);
  }
}

function kindLabel(kind: string): string {
  return (EMAIL_KIND_LABEL as Record<string, string>)[kind] ?? kind.replace(/_/g, " ").toLowerCase();
}

export default function Studio() {
  const [tab, setTab] = useState<Tab>("sent");
  const [data, setData] = useState<StudioData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<string>("");
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/studio${kindFilter ? `?kind=${encodeURIComponent(kindFilter)}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setData((await res.json()) as StudioData);
    } catch {
      setError("Couldn't load the studio. Press Refresh to try again.");
    } finally {
      setBusy(false);
    }
  }, [kindFilter]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- fetch on open and when the filter changes
  }, [load]);

  const openFeedback = data?.feedback.filter((f) => f.status === "OPEN").length ?? 0;

  return (
    <>
      <section className="studio-hero">
        <p className="eyebrow rise" style={{ ["--d" as string]: "0ms" }}>
          Feedback loop
        </p>
        <h1 className="rise" style={{ ["--d" as string]: "80ms" }}>
          Writing <em>studio</em>
        </h1>
        <p className="rise" style={{ ["--d" as string]: "160ms" }}>
          Read every email that went to creators, note what should be better, and change the wording for all future emails. Each change is saved as a new
          version, so you can see which version wrote which email and go back at any time.
        </p>
      </section>

      <div className="row-gap" style={{ justifyContent: "space-between" }}>
        <div className="tabs" role="tablist" aria-label="Studio sections">
          {(
            [
              ["sent", "Sent emails", data?.emails.length],
              ["writing", "Writing & feedback", openFeedback || undefined],
              ["versions", "Versions", data?.versions.length || undefined],
            ] as [Tab, string, number | undefined][]
          ).map(([id, label, count]) => (
            <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} className="tab" onClick={() => setTab(id)}>
              {label}
              {count != null && <span className="tab-count">{count}</span>}
            </button>
          ))}
        </div>
        <button type="button" className={`btn btn-gold btn-small${busy ? " is-busy" : ""}`} onClick={() => void load()} disabled={busy}>
          <GoldIcon />
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="notice notice-error small" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}
      {!data && !error && <p className="history-empty">Loading…</p>}

      {data && tab === "sent" && <SentTab data={data} kindFilter={kindFilter} setKindFilter={setKindFilter} onChange={load} />}
      {flash && (
        <div className="notice notice-ok small fade-in" role="status" style={{ marginBottom: 16 }}>
          {flash}
        </div>
      )}
      {data && tab === "writing" && (
        <WritingTab
          key={data.style.version}
          data={data}
          onSaved={(m?: string) => {
            if (m) setFlash(m);
            void load();
          }}
        />
      )}
      {data && tab === "versions" && (
        <VersionsTab
          data={data}
          onSaved={(m?: string) => {
            if (m) setFlash(m);
            void load();
          }}
        />
      )}
    </>
  );
}

/* ---------------- Sent emails ---------------- */

function SentTab({ data, kindFilter, setKindFilter, onChange }: { data: StudioData; kindFilter: string; setKindFilter: (k: string) => void; onChange: () => void }) {
  return (
    <section id="panel-sent" role="tabpanel" aria-labelledby="tab-sent" className="surface pad">
      <div className="section-head">
        <h2>
          Emails sent to <em>creators</em>
        </h2>
        <div className="field" style={{ margin: 0, minWidth: 220 }}>
          <label htmlFor="kind-filter" className="sr-only">
            Show
          </label>
          <select id="kind-filter" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="">All email types</option>
            {CREATOR_EMAIL_KINDS.map((k) => (
              <option key={k} value={k}>
                {EMAIL_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="muted small" style={{ margin: "6px 0 18px" }}>
        Newest first. Write a correction under any email; it waits in <strong>Writing &amp; feedback</strong> until you change the wording.
      </p>
      {data.emails.length === 0 && <p className="muted">No creator emails yet.</p>}
      {data.emails.map((e) => (
        <MailCard key={e.id} mail={e} onChange={onChange} />
      ))}
    </section>
  );
}

function MailCard({ mail, onChange }: { mail: SentEmail; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function send() {
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/studio/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId: mail.id, feedback: text }) });
    const j = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) setMsg(j.error ?? "Couldn't save the feedback.");
    else {
      setText("");
      setMsg("Saved. It's waiting in Writing & feedback.");
      onChange();
    }
  }
  const when = mail.sentAt ?? mail.queuedAt;
  return (
    <article className="mail-card">
      <div className="mail-meta">
        <span className="kind-chip">{kindLabel(mail.kind)}</span>
        <strong>{mail.subject}</strong>
        <span>to {mail.creatorName ?? mail.to}</span>
        <span>{mail.sentAt ? `sent ${WHEN.format(new Date(when))}` : `${mail.status.toLowerCase()} · ${WHEN.format(new Date(when))}`}</span>
        <span className="version-chip">{mail.styleVersion ? `wording v${mail.styleVersion}` : "original wording"}</span>
        {mail.feedbackCount > 0 && <span>{mail.feedbackCount} note{mail.feedbackCount === 1 ? "" : "s"}</span>}
        {mail.runToken && (
          <Link href={`/runs/${mail.runToken}`} className="small">
            open campaign
          </Link>
        )}
      </div>
      <button type="button" className="linkish small" style={{ marginTop: 10 }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "Hide email" : "Read email and give feedback"}
      </button>
      {open && (
        <>
          <p className="mail-body">{mail.body}</p>
          <div className="feedback-box">
            <label htmlFor={`fb-${mail.id}`} className="small" style={{ fontWeight: 600 }}>
              What should be better next time?
            </label>
            <textarea id={`fb-${mail.id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="e.g. Sound less formal, and sign off as Team Glowleaf." />
            <div className="row-gap">
              <button type="button" className="btn btn-primary btn-small" onClick={() => void send()} disabled={saving || text.trim().length < 3}>
                {saving ? "Saving…" : "Save feedback"}
              </button>
              {msg && (
                <span className="small" role="status">
                  {msg}
                </span>
              )}
            </div>
          </div>
        </>
      )}
    </article>
  );
}

/* ---------------- Writing & feedback ---------------- */

function WritingTab({ data, onSaved }: { data: StudioData; onSaved: (message?: string) => void }) {
  const s = data.style.settings;
  const [greeting, setGreeting] = useState(s.greeting ?? "");
  const [closingNudge, setClosingNudge] = useState(s.closingNudge ?? "");
  const [valediction, setValediction] = useState(s.valediction ?? "");
  const [signOff, setSignOff] = useState(s.signOff ?? "");
  const [notes, setNotes] = useState<Partial<Record<CreatorEmailKind, string>>>(s.notes ?? {});
  const [noteKind, setNoteKind] = useState<CreatorEmailKind>("OPENING");
  const [previewKind, setPreviewKind] = useState<CreatorEmailKind>("OPENING");
  const [why, setWhy] = useState("");
  const [answered, setAnswered] = useState<number[]>([]);
  const [newNote, setNewNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverIssues, setServerIssues] = useState<{ field: string; message: string }[]>([]);

  const draft: StyleSettings = { greeting, closingNudge, valediction, signOff, notes };
  const check = useMemo(() => normaliseStyle(draft), [greeting, closingNudge, valediction, signOff, notes]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = check.ok ? serverIssues : check.issues;
  const sig: Signature = { brandName: data.style.brandName, signOff: data.style.defaultSignOff, style: check.ok ? check.settings : s };
  const shown = preview(previewKind, sig);
  const issueFor = (field: string) => issues.filter((i) => i.field === field).map((i) => i.message);

  const open = data.feedback.filter((f) => f.status === "OPEN");
  const recentDone = data.feedback.filter((f) => f.status !== "OPEN").slice(0, 8);

  async function save() {
    setSaving(true);
    setMsg(null);
    setServerIssues([]);
    const res = await fetch("/api/studio/style", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: draft, note: why, feedbackIds: answered }),
    });
    const j = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setServerIssues(j.issues ?? []);
      setMsg(j.error ?? "Couldn't save the wording.");
      return;
    }
    onSaved(`Saved as version ${j.version}. Every email sent from now on uses this wording.`);
  }

  async function addGeneralNote() {
    const res = await fetch("/api/studio/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emailKind: previewKind, feedback: newNote }) });
    if (res.ok) {
      setNewNote("");
      onSaved();
    } else setMsg(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save the note.");
  }

  async function dismiss(id: number) {
    await fetch(`/api/studio/feedback/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "DISMISSED" }) });
    onSaved();
  }

  return (
    <div id="panel-writing" role="tabpanel" aria-labelledby="tab-writing" className="studio-grid">
      <section className="surface pad">
        <div className="section-head">
          <h2>
            Feedback to <em>act on</em>
          </h2>
          <span className="muted small">{open.length} open</span>
        </div>
        {open.length === 0 ? (
          <p className="muted small">No open feedback. Add notes under any email in Sent emails, or below.</p>
        ) : (
          <ul className="feedback-list" style={{ marginTop: 12 }}>
            {open.map((f) => (
              <li key={f.id}>
                <label className="fb-check">
                  <input type="checkbox" checked={answered.includes(f.id)} onChange={(e) => setAnswered((a) => (e.target.checked ? [...a, f.id] : a.filter((x) => x !== f.id)))} />
                  <span>{f.feedback}</span>
                </label>
                <div className="fb-meta">
                  <span>{f.emailKind ? kindLabel(f.emailKind) : "All emails"}</span>
                  {f.inviteId && <span>on {f.inviteId}</span>}
                  <span>{WHEN.format(new Date(f.createdAt))}</span>
                  <button type="button" className="linkish" onClick={() => void dismiss(f.id)}>
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {open.length > 0 && <p className="muted small">Tick the notes your new wording answers; they are marked as applied when you save.</p>}

        <div className="feedback-box" style={{ marginTop: 18 }}>
          <label htmlFor="general-note" className="small" style={{ fontWeight: 600 }}>
            Add a note for the {EMAIL_KIND_LABEL[previewKind].toLowerCase()} email
          </label>
          <textarea id="general-note" value={newNote} onChange={(e) => setNewNote(e.target.value)} maxLength={1000} placeholder="e.g. Mention that we love their content before talking about the fee." />
          <div>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => void addGeneralNote()} disabled={newNote.trim().length < 3}>
              Add note
            </button>
          </div>
        </div>

        <hr style={{ border: 0, borderTop: "1px solid var(--rule)", margin: "26px 0" }} />

        <div className="section-head">
          <h2>
            Wording for <em>every email</em>
          </h2>
          <span className="version-chip">now v{data.style.version}</span>
        </div>
        <p className="locked-note" style={{ marginTop: 12 }}>
          Fees, deliverables, deadlines, the confirmation question and the &ldquo;reply stop&rdquo; line are always written by the system, so wording changes can never
          change a commercial term. Use <code>{"{first_name}"}</code>, <code>{"{campaign}"}</code> and <code>{"{brand}"}</code> anywhere. No numbers or links.
        </p>

        <Field id="greeting" label="Greeting" hint={`Default: ${data.style.defaults.greeting}`} value={greeting} onChange={setGreeting} errors={issueFor("greeting")} />
        <Field id="closingNudge" label="Closing line after the question" hint={`Default: ${data.style.defaults.closingNudge}`} value={closingNudge} onChange={setClosingNudge} errors={issueFor("closingNudge")} textarea />
        <Field id="valediction" label="Sign-off" hint={`Default: ${data.style.defaults.valediction}`} value={valediction} onChange={setValediction} errors={issueFor("valediction")} />
        <Field id="signOff" label="Signature name" hint={`Default: ${data.style.defaultSignOff}`} value={signOff} onChange={setSignOff} errors={issueFor("signOff")} />

        <div className="field">
          <label htmlFor="note-kind">Extra line for one type of email</label>
          <select
            id="note-kind"
            value={noteKind}
            onChange={(e) => {
              setNoteKind(e.target.value as CreatorEmailKind);
              setPreviewKind(e.target.value as CreatorEmailKind);
            }}
          >
            {CREATOR_EMAIL_KINDS.map((k) => (
              <option key={k} value={k}>
                {EMAIL_KIND_LABEL[k]}
                {notes[k] ? " ✓" : ""}
              </option>
            ))}
          </select>
          <textarea
            aria-label={`Extra line for the ${EMAIL_KIND_LABEL[noteKind].toLowerCase()} email`}
            value={notes[noteKind] ?? ""}
            onChange={(e) => setNotes((n) => ({ ...n, [noteKind]: e.target.value }))}
            maxLength={420}
            placeholder="Shown as its own paragraph just before the sign-off. Leave empty for none."
          />
          {issueFor(`notes.${noteKind}`).map((m) => (
            <span key={m} className="field-error">
              {m}
            </span>
          ))}
        </div>

        <Field id="why" label="What changed, and why (saved with the version)" value={why} onChange={setWhy} errors={[]} />

        <div className="row-gap">
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || !check.ok}>
            {saving ? "Saving…" : "Save as new version"}
          </button>
          {msg && (
            <span className="small" role="status">
              {msg}
            </span>
          )}
        </div>

        {recentDone.length > 0 && (
          <>
            <h3 style={{ marginTop: 28, fontSize: 15 }}>Recently handled</h3>
            <ul className="feedback-list">
              {recentDone.map((f) => (
                <li key={f.id} className={f.status === "APPLIED" ? "is-applied" : "is-dismissed"}>
                  {f.feedback}
                  <div className="fb-meta">
                    <span>{f.status === "APPLIED" ? `Applied in v${f.appliedIn}` : "Dismissed"}</span>
                    {f.emailKind && <span>{kindLabel(f.emailKind)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <aside className="surface pad preview" aria-label="Live preview">
        <div className="section-head">
          <h2>
            Live <em>preview</em>
          </h2>
          <select aria-label="Preview email type" value={previewKind} onChange={(e) => setPreviewKind(e.target.value as CreatorEmailKind)} className="small">
            {CREATOR_EMAIL_KINDS.map((k) => (
              <option key={k} value={k}>
                {EMAIL_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <p className="muted small" style={{ margin: "6px 0 12px" }}>
          Sample creator Riya, standard fee ₹10,000, maximum ₹14,000. Updates as you type.
        </p>
        <p className="preview-subject">Subject: {shown.subject}</p>
        <div className="preview-mail">{shown.body}</div>
      </aside>
    </div>
  );
}

function Field({ id, label, hint, value, onChange, errors, textarea }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; errors: string[]; textarea?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {textarea ? <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={220} /> : <input id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={120} />}
      {hint && <span className="hint">{hint}</span>}
      {errors.map((m) => (
        <span key={m} className="field-error">
          {m}
        </span>
      ))}
    </div>
  );
}

/* ---------------- Versions ---------------- */

function VersionsTab({ data, onSaved }: { data: StudioData; onSaved: (message?: string) => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  async function restore(v: StyleVersion | null) {
    const res = await fetch("/api/studio/style", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: v?.settings ?? {}, note: v ? `Restored version ${v.version}` : "Restored the original wording" }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) onSaved(`Restored ${v ? `version ${v.version}` : "the original wording"} as version ${j.version}.`);
    else setMsg(j.error ?? "Couldn't restore.");
  }
  return (
    <section id="panel-versions" role="tabpanel" aria-labelledby="tab-versions" className="surface pad">
      <div className="section-head">
        <h2>
          Wording <em>versions</em>
        </h2>
        {msg && (
          <span className="small" role="status">
            {msg}
          </span>
        )}
      </div>
      <p className="muted small" style={{ margin: "6px 0 16px" }}>
        The newest version writes every new email. Restoring an older one saves it again as the newest.
      </p>
      <ul className="version-list">
        {data.versions.map((v, i) => (
          <li key={v.version}>
            <span>
              <strong>Version {v.version}</strong> {i === 0 && <span className="version-chip">in use</span>}
              <span className="muted small" style={{ display: "block" }}>
                {WHEN.format(new Date(v.createdAt))} IST{v.note ? ` · ${v.note}` : ""}
              </span>
            </span>
            {i > 0 && (
              <button type="button" className="btn btn-quiet btn-small" onClick={() => void restore(v)}>
                Restore
              </button>
            )}
          </li>
        ))}
        <li>
          <span>
            <strong>Original wording</strong> {data.versions.length === 0 && <span className="version-chip">in use</span>}
            <span className="muted small" style={{ display: "block" }}>
              Built-in text the app started with.
            </span>
          </span>
          {data.versions.length > 0 && (
            <button type="button" className="btn btn-quiet btn-small" onClick={() => void restore(null)}>
              Restore
            </button>
          )}
        </li>
      </ul>
    </section>
  );
}
