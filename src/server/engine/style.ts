/**
 * House style for creator emails: the wording a manager can change from the Writing studio.
 *
 * Only words are editable. Fees, deliverables, deadlines, the confirmation question and the
 * opt-out line are always inserted by the system, so feedback can change the tone of every
 * future email without ever changing a commercial term.
 */

export const CREATOR_EMAIL_KINDS = [
  "OPENING",
  "REMINDER",
  "OFFER",
  "STEP_OFFER",
  "COUNTER_MAX",
  "CLARIFY",
  "ANSWER",
  "AGREEMENT",
  "POLITE_DECLINE",
] as const;
export type CreatorEmailKind = (typeof CREATOR_EMAIL_KINDS)[number];

export const EMAIL_KIND_LABEL: Record<CreatorEmailKind, string> = {
  OPENING: "Invitation",
  REMINDER: "Reminder",
  OFFER: "Offer (creator's own fee)",
  STEP_OFFER: "Raised offer",
  COUNTER_MAX: "Maximum offer",
  CLARIFY: "Clarification",
  ANSWER: "Answer from the brief",
  AGREEMENT: "Agreement",
  POLITE_DECLINE: "Polite decline",
};

/** Editable wording. Empty or missing fields fall back to the defaults. */
export interface StyleSettings {
  greeting?: string;
  closingNudge?: string;
  valediction?: string;
  signOff?: string;
  notes?: Partial<Record<CreatorEmailKind, string>>;
}

export const DEFAULT_STYLE = {
  greeting: "Hi {first_name},",
  closingNudge: `A quick "yes" is all we need, and we'll confirm everything straight away.`,
  valediction: "Warm regards,",
} as const;

export const STYLE_PLACEHOLDERS = ["first_name", "campaign", "brand"] as const;

const LIMITS = { greeting: 80, closingNudge: 200, valediction: 60, signOff: 80, note: 400 } as const;

export interface StyleIssue {
  field: string;
  message: string;
}

/** Removes surrounding space and collapses inner whitespace; custom wording is always one line. */
function clean(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

function checkText(field: string, label: string, value: string, max: number, issues: StyleIssue[]) {
  if (value.length > max) issues.push({ field, message: `${label} is ${value.length} characters; keep it under ${max}.` });
  if (/\d/.test(value)) issues.push({ field, message: `${label} contains a number. Fees, dates and amounts always come from the roster, so custom wording can't include numbers.` });
  if (/₹|\brs\.?(?=\s|$)|\binr\b/i.test(value)) issues.push({ field, message: `${label} mentions money. The fee is always added by the system.` });
  if (/https?:|www\.|@/i.test(value)) issues.push({ field, message: `${label} contains a link or email address. Keep links out of creator emails.` });
  if (/[<>]/.test(value)) issues.push({ field, message: `${label} contains < or >. Use plain text.` });
  for (const m of value.matchAll(/\{([^}]*)\}/g)) {
    if (!(STYLE_PLACEHOLDERS as readonly string[]).includes(m[1])) {
      issues.push({ field, message: `${label} uses {${m[1]}}, which isn't available. Use {first_name}, {campaign} or {brand}.` });
    }
  }
  if (/[{}]/.test(value.replace(/\{(first_name|campaign|brand)\}/g, ""))) issues.push({ field, message: `${label} has an unmatched { or }.` });
}

/** Validates and normalises wording sent from the studio. */
export function normaliseStyle(input: unknown): { ok: true; settings: StyleSettings } | { ok: false; issues: StyleIssue[] } {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const issues: StyleIssue[] = [];
  const out: StyleSettings = {};
  const fields: [keyof Omit<StyleSettings, "notes">, string, number][] = [
    ["greeting", "Greeting", LIMITS.greeting],
    ["closingNudge", "Closing line", LIMITS.closingNudge],
    ["valediction", "Sign-off", LIMITS.valediction],
    ["signOff", "Signature name", LIMITS.signOff],
  ];
  for (const [key, label, max] of fields) {
    const v = clean(raw[key]);
    if (!v) continue;
    checkText(key, label, v, max, issues);
    out[key] = v;
  }
  if (out.greeting && !out.greeting.includes("{first_name}")) {
    issues.push({ field: "greeting", message: "Greeting must include {first_name} so every creator is greeted by name." });
  }
  const rawNotes = (raw.notes && typeof raw.notes === "object" ? raw.notes : {}) as Record<string, unknown>;
  const notes: Partial<Record<CreatorEmailKind, string>> = {};
  for (const [k, v] of Object.entries(rawNotes)) {
    if (!(CREATOR_EMAIL_KINDS as readonly string[]).includes(k)) continue;
    const t = clean(v);
    if (!t) continue;
    checkText(`notes.${k}`, `Note for the ${EMAIL_KIND_LABEL[k as CreatorEmailKind].toLowerCase()} email`, t, LIMITS.note, issues);
    notes[k as CreatorEmailKind] = t;
  }
  if (Object.keys(notes).length) out.notes = notes;
  return issues.length ? { ok: false, issues } : { ok: true, settings: out };
}

/** Replaces {first_name}, {campaign} and {brand}. */
export function fillPlaceholders(text: string, v: { firstName: string; campaign: string; brand: string }): string {
  return text.replace(/\{first_name\}/g, v.firstName).replace(/\{campaign\}/g, v.campaign).replace(/\{brand\}/g, v.brand);
}
