#!/usr/bin/env node
/**
 * node scripts/validate-skills.mjs [--json]
 * Audits the five Glowleaf Claude Code skills against the repository:
 * structure, frontmatter, required sections, reference files, links, code
 * references (paths and function names), cross-file consistency of constants,
 * duplicated instructions, and discoverability of descriptions.
 * Exit code 0 only when every check passes.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = path.join(root, ".claude", "skills");

const SKILLS = {
  "glowleaf-domain-rules": {
    refs: ["business-rules.md", "state-transitions.md", "negotiation-examples.md"],
    sections: ["When this skill applies", "Non-negotiable invariants", "Decision order", "How to change a rule safely", "Red flags"],
  },
  "glowleaf-excel-validation": {
    refs: ["workbook-contract.md", "validation-rules.md", "validation-test-cases.md"],
    sections: ["When this skill applies", "Contract in one glance", "Procedure the code follows", "Error message format", "Money rules", "Dates", "Test cases", "Red flags"],
  },
  "glowleaf-email-negotiation": {
    refs: ["email-policy.md", "reply-interpretation.md", "negotiation-examples.md"],
    sections: ["When this skill applies", "Outbound email rules", "Inbound matching", "Interpretation pipeline", "Strict boundaries for any language model", "Red flags"],
  },
  "glowleaf-reliable-automation": {
    refs: ["scheduler-design.md", "idempotency-and-retries.md", "delivery-reliability.md"],
    sections: ["When this skill applies", "Architecture in one paragraph", "Worker pass order", "Reliability invariants", "Timing", "Red flags"],
  },
  "glowleaf-quality-gate": {
    refs: ["test-matrix.md", "security-checklist.md", "release-checklist.md"],
    sections: ["When this skill applies", "Evidence levels", "Gate procedure", "Completion policy"],
  },
};

const ALLOWED_FRONTMATTER = new Set(["name", "description", "allowed-tools"]);
const STATES = new Set(["QUEUED", "AWAITING_FIRST_REPLY", "AWAITING_OFFER_ACCEPTANCE", "AWAITING_COUNTER_RESPONSE", "AWAITING_CLARIFICATION", "CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"]);

const ANTI_PATTERN_IDENTIFIERS = new Set(["parseInt", "dangerouslySetInnerHTML", "setTimeout", "setInterval"]);

const results = [];
const check = (skill, name, ok, detail = "") => results.push({ skill, check: name, status: ok ? "PASS" : "FAIL", detail });

function read(p) {
  return fs.readFileSync(p, "utf8");
}

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const kv = /^([A-Za-z][\w-]*):\s?(.*)$/.exec(line);
    if (!kv) return { __error: `unparseable line: ${line}` };
    fm[kv[1]] = kv[2].trim();
  }
  return fm;
}

// Repository facts used for consistency checks.
const srcFiles = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs|sql)$/.test(e.name)) srcFiles.push(p);
  }
})(path.join(root, "src"));
for (const extra of ["scripts", "tests", "migrations", "scheduler"]) {
  (function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|sql)$/.test(e.name)) srcFiles.push(p);
    }
  })(path.join(root, extra));
}
const codeText = srcFiles.map(read).join("\n");
const contextTs = read(path.join(root, "src/server/service/context.ts"));
const cfg = (k) => Number(new RegExp(`${k}:\\s*(\\d+)`).exec(contextTs)?.[1]);
const FACTS = {
  reminder: cfg("reminderAfterMin"),
  cutoff: cfg("cutoffAfterMin"),
  deadline: cfg("reportDeadlineMin"),
  attempts: cfg("maxSendAttempts"),
  maxCreatorEmails: cfg("maxCreatorEmailsPerInvitation"),
  dupWindow: cfg("duplicateWindowMin"),
};
const backoff = /BACKOFF_MIN = \[([^\]]+)\]/.exec(read(path.join(root, "src/server/service/outbox.ts")))?.[1].replace(/\s+/g, " ").trim();

const allSkillText = {};

for (const [skill, spec] of Object.entries(SKILLS)) {
  const dir = path.join(skillsDir, skill);
  const skillMd = path.join(dir, "SKILL.md");
  check(skill, "1 folder exists", fs.existsSync(dir), path.relative(root, dir).replace(/\\/g, "/"));
  if (!fs.existsSync(skillMd)) {
    check(skill, "1b SKILL.md exists", false);
    continue;
  }
  const text = read(skillMd);
  allSkillText[skill] = { "SKILL.md": text };

  // 2 frontmatter
  const fm = parseFrontmatter(text);
  const fmOk =
    fm && !fm.__error && fm.name === skill && /^[a-z0-9-]{1,64}$/.test(fm.name) && fm.description && fm.description.length <= 1024 && Object.keys(fm).every((k) => ALLOWED_FRONTMATTER.has(k));
  check(skill, "2 frontmatter valid", Boolean(fmOk), fm ? (fm.__error ?? `keys: ${Object.keys(fm).join(", ")}; description ${fm.description?.length ?? 0} chars`) : "missing --- block");

  // 3 required sections
  const headings = [...text.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1]);
  const missing = spec.sections.filter((s) => !headings.some((h) => h.startsWith(s)));
  check(skill, "3 required sections", missing.length === 0, missing.length ? `missing: ${missing.join("; ")}` : `${spec.sections.length} present`);
  check(skill, "3b SKILL.md under 500 lines", text.split("\n").length < 500, `${text.split("\n").length} lines`);

  // 4 reference files
  const refDir = path.join(dir, "references");
  const refProblems = [];
  for (const r of spec.refs) {
    const p = path.join(refDir, r);
    if (!fs.existsSync(p)) refProblems.push(`${r} missing`);
    else {
      const t = read(p);
      allSkillText[skill][`references/${r}`] = t;
      if (t.trim().length < 800) refProblems.push(`${r} too short (${t.trim().length} chars)`);
      if (!text.includes(`references/${r}`)) refProblems.push(`${r} not linked from SKILL.md`);
    }
  }
  const extra = fs.existsSync(refDir) ? fs.readdirSync(refDir).filter((f) => !spec.refs.includes(f)) : [];
  if (extra.length) refProblems.push(`unexpected: ${extra.join(", ")}`);
  check(skill, "4 reference files exist, non-empty, linked", refProblems.length === 0, refProblems.join("; ") || `${spec.refs.length} files`);

  // 5 links and code references
  const linkProblems = [];
  for (const [file, t] of Object.entries(allSkillText[skill])) {
    const base = path.dirname(path.join(dir, file));
    for (const m of t.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      const target = m[1];
      if (/^https?:/.test(target)) continue;
      if (!fs.existsSync(path.resolve(base, target))) linkProblems.push(`${file}: link ${target}`);
    }
    for (const m of t.matchAll(/`((?:src|tests|migrations|scripts|scheduler|fixtures|public)\/[A-Za-z0-9_./[\]-]+?)`/g)) {
      const p = m[1].replace(/[.,)]$/, "");
      if (p.includes("*") || p.includes("<")) continue;
      if (p.startsWith("fixtures/private")) continue; // git-ignored, local only
      if (!fs.existsSync(path.join(root, p))) linkProblems.push(`${file}: path ${p}`);
    }
    for (const m of t.matchAll(/`([a-z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]*)(?:\(\))?`/g)) {
      const id = m[1];
      if (["dedupe_key", "inQuestion", "interestOnly", "negatesOffer", "scopeChange", "factualQuestion", "unansweredQuestion", "authoredText", "autoReply", "optOut", "submissionKey", "confirmNew", "offerPaise", "capPaise"].includes(id)) {
        if (!codeText.includes(id)) linkProblems.push(`${file}: field ${id}`);
        continue;
      }
      // Platform APIs named in "Red flags" / checklists as things the code must NOT use.
      if (ANTI_PATTERN_IDENTIFIERS.has(id)) continue;
      const defined = new RegExp(`(function\\s+${id}\\b|const\\s+${id}\\b|class\\s+${id}\\b|\\b${id}\\s*[:=(]|\\b${id}\\??:)`).test(codeText);
      if (!defined) linkProblems.push(`${file}: identifier ${id}`);
    }
  }
  check(skill, "5 internal links, paths and identifiers resolve", linkProblems.length === 0, linkProblems.slice(0, 12).join("; ") || "all resolve");

  // 8 discoverability
  const d = fm?.description ?? "";
  const discover = d.length >= 200 && /Glowleaf/.test(d) && /\bUse (when|whenever|before)\b/.test(d);
  check(skill, "8 description supports discovery", discover, `${d.length} chars`);

  // 9 loadable: frontmatter at byte 0, UTF-8 without BOM, no tabs in frontmatter
  const raw = fs.readFileSync(skillMd);
  const loadable = raw[0] === 0x2d && !(raw[0] === 0xef && raw[1] === 0xbb) && fm && !fm.__error;
  check(skill, "9 loadable by Claude Code (frontmatter at start, no BOM)", Boolean(loadable));
}

// 6 contradictions across all skill files vs code facts
const everything = Object.entries(allSkillText).flatMap(([s, files]) => Object.entries(files).map(([f, t]) => ({ s, f, t })));
const contra = [];
for (const { s, f, t } of everything) {
  for (const m of t.matchAll(/T\+(\d+)/g)) {
    const n = Number(m[1]);
    if (![0, FACTS.reminder, FACTS.cutoff, FACTS.deadline].includes(n)) contra.push(`${s}/${f}: T+${n}`);
  }
  for (const m of t.matchAll(/\b(AWAITING_[A-Z_]+|NO_RESPONSE)\b/g)) if (!STATES.has(m[1])) contra.push(`${s}/${f}: unknown state ${m[1]}`);
  for (const m of t.matchAll(/maxSendAttempts`? \((\d+)\)/g)) if (Number(m[1]) !== FACTS.attempts) contra.push(`${s}/${f}: maxSendAttempts ${m[1]}`);
  for (const m of t.matchAll(/(\d+)-email-per-invitation|maxCreatorEmailsPerInvitation`? \((\d+)\)|\((\d+)\) reached/g)) {
    const n = Number(m[1] ?? m[2] ?? m[3]);
    if (n !== FACTS.maxCreatorEmails) contra.push(`${s}/${f}: max creator emails ${n}`);
  }
  for (const m of t.matchAll(/within (\d+) minutes/g)) if (Number(m[1]) !== FACTS.dupWindow) contra.push(`${s}/${f}: duplicate window ${m[1]}`);
  for (const m of t.matchAll(/1, 2, 4, 8, 15(, 30)?/g)) if (!m[1] && backoff === "1, 2, 4, 8, 15, 30") contra.push(`${s}/${f}: backoff list truncated`);
  for (const m of t.matchAll(/`([a-z]+):<[^`>]+>(?::<[^`>]+>)?`/g)) {
    const prefix = m[1];
    if (!new RegExp("`" + prefix + ":\\$\\{|\"" + prefix + ":|'" + prefix + ":").test(codeText) && !codeText.includes(`${prefix}:\${`)) contra.push(`${s}/${f}: dedupe prefix ${prefix} not in code`);
  }
  if (/glowleaf-outreach\.vercel\.app/.test(t) && !/not `?glowleaf-outreach\.vercel\.app|belongs to another project|which belongs to another/.test(t)) contra.push(`${s}/${f}: wrong production URL without warning`);
}
check("all", "6 no contradictions with code constants (timing, states, retries, keys, URL)", contra.length === 0, contra.slice(0, 12).join("; ") || `reminder ${FACTS.reminder}, cutoff ${FACTS.cutoff}, deadline ${FACTS.deadline}, attempts ${FACTS.attempts}, backoff [${backoff}]`);

// 7 duplicated instruction paragraphs across SKILL.md files
const paraOwners = new Map();
const dups = [];
for (const [s, files] of Object.entries(allSkillText)) {
  for (const p of files["SKILL.md"].split(/\n\s*\n/).map((x) => x.trim()).filter((x) => x.length > 140 && !x.startsWith("---"))) {
    if (paraOwners.has(p) && paraOwners.get(p) !== s) dups.push(`${paraOwners.get(p)} & ${s}: "${p.slice(0, 60)}…"`);
    else paraOwners.set(p, s);
  }
}
check("all", "7 no duplicated instruction paragraphs across skills", dups.length === 0, dups.join("; ") || `${paraOwners.size} paragraphs unique`);

// Self-check: the identifier detector must reject an unknown name and accept a real one.
const isDefined = (id) => new RegExp(`(function\\s+${id}\\b|const\\s+${id}\\b|class\\s+${id}\\b|\\b${id}\\s*[:=(]|\\b${id}\\??:)`).test(codeText);
check("all", "self-check: identifier detector discriminates", !isDefined("definitelyNotDefinedXyz") && isDefined("decide") && isDefined("queueMessage"));

// CLAUDE.md wiring
const claudeMd = path.join(root, "CLAUDE.md");
const cm = fs.existsSync(claudeMd) ? read(claudeMd) : "";
const wired = /GLOWLEAF SKILL ACTIVATION MATRIX/.test(cm) && Object.keys(SKILLS).every((s) => cm.includes(s));
check("all", "CLAUDE.md activation matrix lists all five skills", wired);

const pad = (s, n) => String(s).padEnd(n);
if (process.argv.includes("--json")) console.log(JSON.stringify(results, null, 2));
else if (process.argv.includes("--markdown")) {
  console.log("| Status | Skill | Check | Detail |\n|---|---|---|---|");
  for (const r of results) console.log(`| ${r.status} | ${r.skill} | ${r.check} | ${String(r.detail).replace(/\|/g, "/")} |`);
  console.log(`\n**${results.filter((r) => r.status === "PASS").length}/${results.length} checks passed.**`);
} else {
  for (const r of results) console.log(`${pad(r.status, 5)} ${pad(r.skill, 29)} ${pad(r.check, 62)} ${r.detail}`);
  const failed = results.filter((r) => r.status === "FAIL").length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
}
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
