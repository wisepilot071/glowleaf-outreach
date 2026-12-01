"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

interface Issue {
  sheet: string;
  row: number | null;
  field: string | null;
  message: string;
  correction: string;
  text: string;
}

type Result =
  | { kind: "invalid"; errors: Issue[]; notified: string[] }
  | { kind: "recent_duplicate"; runToken: string; receivedAt: string }
  | { kind: "error"; message: string };

function newKey(): string {
  return (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, "");
}

function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const MAX_BYTES = 10 * 1024 * 1024;
/** Requests above ~4.5 MB are refused by the host, so bigger files go up in 3 MB parts. */
const PART_BYTES = 3 * 1024 * 1024;

const IST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

export default function UploadPanel() {
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState<string>("");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  function choose(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    setKey(newKey()); // one key per deliberate submission; retries reuse it
    setResult(null);
  }

  async function submit(confirmNew = false) {
    if (!file || busy) return;
    const submissionKey = confirmNew ? newKey() : key;
    if (confirmNew) setKey(submissionKey);
    setBusy(true);
    setResult(null);
    if (file.size > MAX_BYTES) {
      setBusy(false);
      setResult({ kind: "error", message: `That file is ${formatSize(file.size)}. The limit is 10 MB; upload the roster workbook only.` });
      return;
    }
    const body = new FormData();
    body.set("submissionKey", submissionKey);
    if (confirmNew) body.set("confirmNew", "1");
    try {
      if (file.size <= PART_BYTES) body.set("file", file);
      else {
        // Large workbook: send it in parts (each request stays under the hosting body limit), then submit.
        const uploadKey = newKey();
        const count = Math.ceil(file.size / PART_BYTES);
        for (let i = 0; i < count; i++) {
          const part = new FormData();
          part.set("uploadKey", uploadKey);
          part.set("index", String(i));
          part.set("count", String(count));
          part.set("part", file.slice(i * PART_BYTES, (i + 1) * PART_BYTES));
          const r = await fetch("/api/upload/part", { method: "POST", body: part });
          if (!r.ok) throw new Error("part");
        }
        body.set("uploadKey", uploadKey);
        body.set("fileName", file.name);
      }
      const res = await fetch("/api/upload", { method: "POST", body });
      const data = await res.json().catch(() => ({ kind: "error", message: "The server sent an unexpected response." }));
      if (data.kind === "created" || data.kind === "existing") {
        router.push(`/runs/${data.runToken}`);
        return;
      }
      setResult(data as Result);
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch {
      setResult({ kind: "error", message: "Could not reach the server. Check your connection and press Upload again; the same submission will not be sent twice." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="surface pad" aria-labelledby="upload-title">
      <div className="section-head">
        <h2 id="upload-title">
          Upload campaign <em>roster</em>
        </h2>
        <a className="small" href="/glowleaf-roster-template.xlsx" download>
          Download template
        </a>
      </div>
      <p className="muted small" style={{ margin: "6px 0 16px" }}>
        Excel <span className="mono">.xlsx</span>, up to 10 MB, with sheets <span className="sheet-chip">Creators</span>
        <span className="sheet-chip">Invitations</span>
      </p>

      <label
        htmlFor={inputId}
        className={`drop${over ? " is-over" : ""}${file ? " is-compact" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          choose(e.dataTransfer.files?.[0]);
        }}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => choose(e.target.files?.[0])}
        />
        {file ? (
          <>
            <span className="file-row">
              <span className="file-icon" aria-hidden="true">
                XLSX
              </span>
              <span style={{ minWidth: 0 }}>
                <span className="file-name" style={{ display: "block" }}>
                  {file.name}
                </span>
                <span className="muted tiny">{formatSize(file.size)} · selected</span>
              </span>
            </span>
            <span className="small" style={{ color: "var(--leaf)", fontWeight: 600 }}>
              Change file
            </span>
          </>
        ) : (
          <>
            <svg width="54" height="54" viewBox="0 0 48 48" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <defs>
                <linearGradient id="up-leaf" x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0" stopColor="#285747" />
                  <stop offset="1" stopColor="#3E7A63" />
                </linearGradient>
              </defs>
              <path d="M10 40 C 14 26, 24 16, 40 10 C 38 26, 28 36, 10 40 Z" fill="url(#up-leaf)" />
              <path d="M10 40 C 20 30, 30 20, 40 10" stroke="#FBF7EF" strokeWidth="1.6" />
              <circle cx="38" cy="38" r="5" fill="#F0B85A" />
            </svg>
            <span className="drop-title">Drop the roster here</span>
            <span className="muted small">or choose a file · press Enter or Space to browse</span>
          </>
        )}
      </label>

      <div className="row-gap" style={{ marginTop: 16 }}>
        <button type="button" className="btn btn-primary" onClick={() => (file ? submit(false) : inputRef.current?.click())} disabled={busy} aria-describedby="upload-help">
          {busy ? "Checking roster…" : "Upload campaign roster"}
        </button>
        <span id="upload-help" className="muted small">
          {file ? "Checked in full before anyone is emailed." : "Choose a file first."}
        </span>
      </div>

      <div ref={resultRef} tabIndex={-1} aria-live="polite" style={{ outline: "none" }}>
        {result?.kind === "error" && (
          <div className="notice notice-error fade-in" style={{ marginTop: 18 }} role="alert">
            {result.message}
          </div>
        )}
        {result?.kind === "recent_duplicate" && (
          <div className="notice notice-warn fade-in" style={{ marginTop: 18 }}>
            <strong>This exact roster was already uploaded at {IST.format(new Date(result.receivedAt))}.</strong>
            <div className="small" style={{ marginTop: 4 }}>
              If you meant to retry, open that run. Starting again would email every creator a second time.
            </div>
            <div className="row-gap" style={{ marginTop: 12 }}>
              <a className="btn btn-primary btn-small" href={`/runs/${result.runToken}`}>
                Open the earlier run
              </a>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => submit(true)} disabled={busy}>
                Start a new campaign anyway
              </button>
            </div>
          </div>
        )}
        {result?.kind === "invalid" && (
          <div className="notice notice-error fade-in" style={{ marginTop: 18 }} role="alert">
            <strong>
              The roster wasn&rsquo;t accepted. No creator has been contacted.
            </strong>
            <div className="small" style={{ marginTop: 4 }}>
              Fix {result.errors.length === 1 ? "this problem" : `these ${result.errors.length} problems`} in Excel and upload again.
              {result.notified.length > 0 && ` The same list is being emailed to ${result.notified.join(", ")}.`}
            </div>
            <ul className="error-list">
              {result.errors.map((e, i) => (
                <li key={i}>
                  <div>
                    <span className="error-where">{e.row ? `${e.sheet}, row ${e.row}` : e.sheet}</span> — {e.message}
                  </div>
                  <div className="error-fix">Fix: {e.correction}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
