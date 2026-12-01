import ExcelJS from "exceljs";
import { MoneyError, parseRosterAmountText, rupeesNumberToPaise, type Paise } from "../money";

export const CREATORS_SHEET = "Creators";
export const INVITATIONS_SHEET = "Invitations";

export const CREATOR_HEADERS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"] as const;
export const INVITATION_HEADERS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"] as const;

/** Optional Invitations columns. Only used when present and filled; never inferred. */
const OPTIONAL_INVITATION_HEADERS: Record<string, "product" | "brief" | "exclusivity" | "usage"> = {
  product: "product",
  brief: "brief",
  exclusivity: "exclusivity",
  exclusivity_terms: "exclusivity",
  usage_rights: "usage",
  usage_terms: "usage",
  ad_usage: "usage",
  content_usage: "usage",
};

export const MAX_DATA_ROWS = 1000;

export interface RosterInvitation {
  row: number;
  position: number;
  inviteId: string;
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  niche: string | null;
  managerEmail: string;
  campaign: string;
  deliverables: string;
  postDeadline: string; // YYYY-MM-DD, calendar date as written
  product: string | null;
  brief: string | null;
  exclusivityTerms: string | null;
  usageTerms: string | null;
  standardFeePaise: Paise;
  maxFeePaise: Paise;
}

export interface ValidationIssue {
  sheet: string;
  row: number | null;
  field: string | null;
  message: string;
  correction: string;
  text: string;
}

export type ParseResult =
  | { ok: true; invitations: RosterInvitation[]; creatorCount: number }
  | { ok: false; errors: ValidationIssue[]; managerEmails: string[] };

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function isValidEmail(s: string): boolean {
  return s.length <= 254 && EMAIL_RE.test(s);
}

export function normalizeEmail(s: string): string {
  return s.trim().toLowerCase();
}

function issue(sheet: string, row: number | null, field: string | null, message: string, correction: string): ValidationIssue {
  const where = row == null ? sheet : `${sheet}, row ${row}`;
  return { sheet, row, field, message, correction, text: `${where} — ${message}` };
}

function normHeader(v: string): string {
  return v.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

type Cell = ExcelJS.Cell;

/** Text exactly as the manager sees it, trimmed. Numbers keep their displayed form so IDs keep leading zeros. */
function cellText(cell: Cell): string {
  const v = cell.value;
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return (cell.text ?? String(v)).trim();
  if (typeof v === "boolean") return String(v);
  if (v instanceof Date) return isoDateUtc(v);
  if (typeof v === "object") {
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("").trim();
    if ("hyperlink" in v) {
      const t = (v as { text?: unknown }).text;
      const text = typeof t === "string" ? t : t && typeof t === "object" && "richText" in t ? (t as { richText: { text: string }[] }).richText.map((r) => r.text).join("") : "";
      return (text || String((v as { hyperlink: string }).hyperlink).replace(/^mailto:/i, "")).trim();
    }
    if ("result" in v) {
      const r = (v as { result?: unknown }).result;
      if (r instanceof Date) return isoDateUtc(r);
      return r == null ? "" : String(r).trim();
    }
    if ("error" in v) return String((v as { error: string }).error);
  }
  return String(v).trim();
}

/** Raw typed value (resolving formulas), used for fees and dates. */
function cellRaw(cell: Cell): unknown {
  const v = cell.value;
  if (v && typeof v === "object" && !(v instanceof Date) && "result" in v) return (v as { result?: unknown }).result;
  if (v && typeof v === "object" && !(v instanceof Date) && ("richText" in v || "hyperlink" in v)) return cellText(cell);
  return v;
}

function isoDateUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 9999 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function spoken(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

function dmy(d: Date, dayFirst: boolean): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return dayFirst ? `${dd}-${mm}-${d.getUTCFullYear()}` : `${mm}-${dd}-${d.getUTCFullYear()}`;
}

/** An Excel number format that displays a date exactly as YYYY-MM-DD (e.g. `yyyy-mm-dd`, `yyyy\-mm\-dd`). */
function isIsoDateFormat(numFmt: string | undefined): boolean {
  const f = (numFmt ?? "").replace(/\\|"|\[[^\]]*\]/g, "").trim().toLowerCase();
  return f === "yyyy-mm-dd";
}

const ISO_FIX = "Write the posting deadline exactly like the template, as YYYY-MM-DD text, e.g. 2026-12-15.";

export type DeadlineResult = { ok: true; date: string } | { ok: false; reason: string; fix: string };

/**
 * The posting deadline must be written as the template writes it: YYYY-MM-DD.
 * Anything else is rejected, because a date like 05-06-2026 means 5 June in India and
 * 6 May in other Excel settings, and the deadline is quoted to creators word for word.
 * An Excel date cell is accepted only when the cell itself is formatted as yyyy-mm-dd.
 */
export function parseDeadline(raw: unknown, numFmt?: string): DeadlineResult {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { ok: false, reason: "is not a valid date", fix: ISO_FIX };
    const iso = isoDateUtc(raw);
    if (isIsoDateFormat(numFmt)) return { ok: true, date: iso };
    return {
      ok: false,
      reason: `is formatted as an Excel date, not written as YYYY-MM-DD like the template (Excel shows the same date as ${dmy(raw, true)} on some computers and ${dmy(raw, false)} on others)`,
      fix: `If you mean ${spoken(iso)}, type it as text: ${iso} (start the cell with an apostrophe, '${iso}, or format the column as Text).`,
    };
  }
  if (typeof raw === "number") return { ok: false, reason: `is a plain number (${raw}), not a date`, fix: ISO_FIX };
  if (typeof raw !== "string") return { ok: false, reason: "is not a date", fix: ISO_FIX };
  const s = raw.trim();

  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const d = validYmd(+m[1], +m[2], +m[3]);
    return d ? { ok: true, date: d } : { ok: false, reason: `"${s}" is not a real calendar date`, fix: ISO_FIX };
  }

  const wrongFormat = (iso: string | null, note = "") =>
    ({
      ok: false,
      reason: `"${s}" is not in the YYYY-MM-DD format used by the template${note}`,
      fix: iso ? `If you mean ${spoken(iso)}, write it as ${iso}.` : ISO_FIX,
    }) as const;

  // Year first but with other separators or no zero padding: 2026/12/20, 2026-1-5, 2026.12.20
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) {
    const d = validYmd(+m[1], +m[2], +m[3]);
    return d ? wrongFormat(d) : { ok: false, reason: `"${s}" is not a real calendar date`, fix: ISO_FIX };
  }

  // Day/month first: 20-12-2026, 20/12/2026, 05.06.2026
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const dayFirst = validYmd(y, b, a);
    const monthFirst = validYmd(y, a, b);
    if (dayFirst && monthFirst && dayFirst !== monthFirst) {
      return {
        ok: false,
        reason: `"${s}" is not in the YYYY-MM-DD format used by the template and is ambiguous: it could mean ${spoken(dayFirst)} or ${spoken(monthFirst)}`,
        fix: `Write the date you mean as YYYY-MM-DD: ${dayFirst} for ${spoken(dayFirst)}, or ${monthFirst} for ${spoken(monthFirst)}.`,
      };
    }
    const only = dayFirst ?? monthFirst;
    return only ? wrongFormat(only) : { ok: false, reason: `"${s}" is not a real calendar date`, fix: ISO_FIX };
  }

  // Written month names: "20 December 2026", "Dec 20, 2026"
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]+)\.?,?[\s-]+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const d = validYmd(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    return d ? wrongFormat(d) : { ok: false, reason: `"${s}" is not a real calendar date`, fix: ISO_FIX };
  }
  m = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[1].toLowerCase()]) {
    const d = validYmd(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    return d ? wrongFormat(d) : { ok: false, reason: `"${s}" is not a real calendar date`, fix: ISO_FIX };
  }
  return { ok: false, reason: `"${s}" is not a date in the YYYY-MM-DD format used by the template`, fix: ISO_FIX };
}

function parseFee(raw: unknown): { ok: true; paise: Paise } | { ok: false; reason: string } {
  try {
    if (typeof raw === "number") return { ok: true, paise: rupeesNumberToPaise(raw) };
    if (typeof raw === "string") return { ok: true, paise: parseRosterAmountText(raw) };
    if (raw instanceof Date) return { ok: false, reason: "is a date, not an amount" };
    return { ok: false, reason: "is not a number" };
  } catch (e) {
    return { ok: false, reason: e instanceof MoneyError ? e.message : "is not a valid amount" };
  }
}

interface SheetRow {
  row: number;
  get(field: string): Cell | undefined;
}

interface SheetData {
  headerRow: number;
  columns: Map<string, number>;
  rows: SheetRow[];
}

function readSheet(ws: ExcelJS.Worksheet, sheetName: string, required: readonly string[], errors: ValidationIssue[]): SheetData | null {
  let headerRowNum = 0;
  const columns = new Map<string, number>();
  const rows: SheetRow[] = [];
  let tooMany = false;
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const texts: string[] = [];
    row.eachCell({ includeEmpty: false }, (cell) => {
      texts.push(cellText(cell));
    });
    if (texts.every((t) => t === "")) return; // fully blank row
    if (!headerRowNum) {
      headerRowNum = rowNumber;
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        const h = normHeader(cellText(cell));
        if (!h) return;
        if (columns.has(h)) {
          errors.push(issue(sheetName, rowNumber, h, `header "${h}" appears more than once`, `Keep one "${h}" column and delete the duplicate.`));
        } else columns.set(h, col);
      });
      return;
    }
    if (rows.length >= MAX_DATA_ROWS) {
      tooMany = true;
      return;
    }
    rows.push({ row: rowNumber, get: (field) => (columns.has(field) ? row.getCell(columns.get(field)!) : undefined) });
  });
  if (tooMany) errors.push(issue(sheetName, null, null, `has more than ${MAX_DATA_ROWS} rows`, `Split the roster into files of at most ${MAX_DATA_ROWS} rows.`));
  if (!headerRowNum) {
    errors.push(issue(sheetName, null, null, "is empty", `Add a header row: ${required.join(", ")}.`));
    return null;
  }
  const missing = required.filter((h) => !columns.has(h));
  for (const h of missing) {
    errors.push(issue(sheetName, headerRowNum, h, `column "${h}" is missing`, `Add a "${h}" column to the header row (expected: ${required.join(", ")}).`));
  }
  if (missing.length) return null;
  return { headerRow: headerRowNum, columns, rows };
}

function findSheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet | undefined {
  return wb.worksheets.find((w) => w.name === name) ?? wb.worksheets.find((w) => w.name.trim().toLowerCase() === name.toLowerCase());
}

export async function parseWorkbook(buffer: ArrayBuffer | Buffer): Promise<ParseResult> {
  const errors: ValidationIssue[] = [];
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as ArrayBuffer);
  } catch {
    return {
      ok: false,
      managerEmails: [],
      errors: [issue("Workbook", null, null, "could not be read as an Excel .xlsx file", "Save the roster from Excel as .xlsx (Excel Workbook) and upload it again.")],
    };
  }

  const creatorsWs = findSheet(wb, CREATORS_SHEET);
  const invitationsWs = findSheet(wb, INVITATIONS_SHEET);
  if (!creatorsWs) errors.push(issue("Workbook", null, null, `sheet "${CREATORS_SHEET}" is missing`, `Add a sheet named "${CREATORS_SHEET}" with columns: ${CREATOR_HEADERS.join(", ")}.`));
  if (!invitationsWs) errors.push(issue("Workbook", null, null, `sheet "${INVITATIONS_SHEET}" is missing`, `Add a sheet named "${INVITATIONS_SHEET}" with columns: ${INVITATION_HEADERS.join(", ")}.`));

  const creatorsData = creatorsWs ? readSheet(creatorsWs, CREATORS_SHEET, CREATOR_HEADERS, errors) : null;
  const invitationsData = invitationsWs ? readSheet(invitationsWs, INVITATIONS_SHEET, INVITATION_HEADERS, errors) : null;

  // Manager addresses that look reliable, even when the rest of the workbook is invalid.
  const managerEmails = new Set<string>();
  if (invitationsData) {
    for (const r of invitationsData.rows) {
      const c = r.get("manager_email");
      const v = c ? cellText(c) : "";
      if (v && isValidEmail(v)) managerEmails.add(normalizeEmail(v));
    }
  }

  // ---- Creators ----
  interface CreatorRec { row: number; id: string; name: string; email: string; niche: string | null; standard: Paise | null; max: Paise | null }
  const creators = new Map<string, CreatorRec>();
  const dupCreator = new Set<string>();
  const seenCreatorEmail = new Map<string, { row: number; id: string }>();
  if (creatorsData) {
    if (creatorsData.rows.length === 0) errors.push(issue(CREATORS_SHEET, null, null, "has no creator rows", "Add at least one creator below the header row."));
    for (const r of creatorsData.rows) {
      const txt = (f: string) => {
        const c = r.get(f);
        return c ? cellText(c) : "";
      };
      const id = txt("creator_id");
      const name = txt("name");
      const email = txt("email");
      const niche = txt("niche");
      if (!id) errors.push(issue(CREATORS_SHEET, r.row, "creator_id", "creator_id is empty", "Enter a unique creator ID, e.g. C001."));
      if (!name) errors.push(issue(CREATORS_SHEET, r.row, "name", "name is empty", "Enter the creator's name."));
      if (!email) errors.push(issue(CREATORS_SHEET, r.row, "email", `creator ${id || "(no ID)"} has no email address`, "Enter the creator's email address."));
      else if (!isValidEmail(email)) errors.push(issue(CREATORS_SHEET, r.row, "email", `email "${email}" is not a valid email address`, "Enter a single address like name@example.com."));
      else {
        const key = email.toLowerCase();
        const first = seenCreatorEmail.get(key);
        if (first) {
          errors.push(
            issue(
              CREATORS_SHEET,
              r.row,
              "email",
              `email ${email} is repeated: it is already used by creator ${first.id} on row ${first.row}`,
              `Each creator should appear once. If ${id || "this row"} is the same person as ${first.id}, delete this row and use ${first.id} in Invitations; otherwise correct the email address.`,
            ),
          );
        } else seenCreatorEmail.set(key, { row: r.row, id: id || "(no ID)" });
      }

      const fees: { standard: Paise | null; max: Paise | null } = { standard: null, max: null };
      for (const [field, key] of [["standard_fee", "standard"], ["max_fee", "max"]] as const) {
        const c = r.get(field);
        const raw = c ? cellRaw(c) : null;
        if (raw == null || (typeof raw === "string" && raw.trim() === "")) {
          errors.push(issue(CREATORS_SHEET, r.row, field, `${field} is empty`, `Enter the ${field.replace("_", " ")} in rupees, e.g. 10000.`));
          continue;
        }
        const p = parseFee(raw);
        if (!p.ok) errors.push(issue(CREATORS_SHEET, r.row, field, `${field} ${p.reason}`, "Enter a plain rupee amount, e.g. 10000."));
        else if (p.paise <= 0) errors.push(issue(CREATORS_SHEET, r.row, field, `${field} must be greater than zero`, "Enter a positive rupee amount."));
        else fees[key] = p.paise;
      }
      if (fees.standard != null && fees.max != null && fees.standard > fees.max) {
        errors.push(issue(CREATORS_SHEET, r.row, "max_fee", "standard_fee is higher than max_fee", "Make max_fee equal to or higher than standard_fee."));
      }
      if (id) {
        if (creators.has(id)) {
          if (!dupCreator.has(id)) errors.push(issue(CREATORS_SHEET, creators.get(id)!.row, "creator_id", `creator_id ${id} is used more than once`, `Give each creator a unique ID (also used on row ${r.row}).`));
          errors.push(issue(CREATORS_SHEET, r.row, "creator_id", `creator_id ${id} is used more than once`, `Give each creator a unique ID (first used on row ${creators.get(id)!.row}).`));
          dupCreator.add(id);
        } else {
          creators.set(id, { row: r.row, id, name, email, niche: niche || null, standard: fees.standard, max: fees.max });
        }
      }
    }
  }

  // ---- Invitations ----
  const out: RosterInvitation[] = [];
  if (invitationsData) {
    if (invitationsData.rows.length === 0) errors.push(issue(INVITATIONS_SHEET, null, null, "has no invitation rows", "Add at least one invitation below the header row."));
    const seenInvite = new Map<string, number>();
    const seenCreatorCampaign = new Map<string, { row: number; inviteId: string }>();
    const optionalCols = [...invitationsData.columns.keys()].filter((h) => h in OPTIONAL_INVITATION_HEADERS);
    for (const r of invitationsData.rows) {
      const txt = (f: string) => {
        const c = r.get(f);
        return c ? cellText(c) : "";
      };
      const inviteId = txt("invite_id");
      const creatorId = txt("creator_id");
      const campaign = txt("campaign");
      const deliverables = txt("deliverables");
      const manager = txt("manager_email");
      let rowOk = true;
      const err = (field: string, message: string, correction: string) => {
        rowOk = false;
        errors.push(issue(INVITATIONS_SHEET, r.row, field, message, correction));
      };
      if (!inviteId) err("invite_id", "invite_id is empty", "Enter a unique invite ID, e.g. INV-001.");
      else if (seenInvite.has(inviteId)) err("invite_id", `invite_id ${inviteId} is used more than once`, `Give each invitation a unique ID (first used on row ${seenInvite.get(inviteId)}).`);
      else seenInvite.set(inviteId, r.row);
      if (inviteId && /[\[\]\r\n]/.test(inviteId)) err("invite_id", `invite_id "${inviteId}" contains brackets or line breaks`, "Use letters, digits and dashes only, e.g. INV-001.");

      if (!creatorId) err("creator_id", "creator_id is empty", "Enter the ID of a creator listed in the Creators sheet.");
      else if (dupCreator.has(creatorId)) err("creator_id", `creator_id ${creatorId} matches more than one row in Creators`, "Fix the duplicate creator ID in the Creators sheet.");
      else if (!creators.has(creatorId)) err("creator_id", `creator_id ${creatorId} does not exist in Creators`, `Add creator ${creatorId} to the Creators sheet or correct the ID.`);
      else if (!creators.get(creatorId)!.email) err("creator_id", `creator ${creatorId} has no email address in Creators (row ${creators.get(creatorId)!.row})`, "Add the creator's email address in the Creators sheet.");

      if (!campaign) err("campaign", "campaign is empty", "Enter the campaign name, e.g. Glow Serum Launch.");
      else if (creatorId) {
        const key = `${creatorId}\u0000${campaign.toLowerCase().replace(/\s+/g, " ")}`;
        const first = seenCreatorCampaign.get(key);
        if (first) {
          err(
            "creator_id",
            `creator ${creatorId} is invited to "${campaign}" twice (already on row ${first.row} as ${first.inviteId || "an invitation"})`,
            `Keep one invitation per creator per campaign: delete this row, or merge its deliverables and deadline into row ${first.row}.`,
          );
        } else seenCreatorCampaign.set(key, { row: r.row, inviteId });
      }
      if (!deliverables) err("deliverables", "deliverables is empty", "Describe what the creator must post, e.g. 1 Reel and 2 Stories.");
      if (!manager) err("manager_email", `invitation ${inviteId || "(no ID)"} has no manager email`, "Enter the email address of the brand manager to report to.");
      else if (!isValidEmail(manager)) err("manager_email", `manager_email "${manager}" is not a valid email address`, "Enter a single address like manager@example.com.");

      const dc = r.get("post_deadline");
      const draw = dc ? cellRaw(dc) : null;
      let deadline = "";
      if (draw == null || (typeof draw === "string" && draw.trim() === "")) err("post_deadline", "post_deadline is empty", "Enter the posting deadline as YYYY-MM-DD, e.g. 2026-12-15.");
      else {
        const d = parseDeadline(draw, dc?.numFmt);
        if (!d.ok) err("post_deadline", `post_deadline ${d.reason}`, d.fix);
        else deadline = d.date;
      }

      const opt: Record<"product" | "brief" | "exclusivity" | "usage", string | null> = { product: null, brief: null, exclusivity: null, usage: null };
      for (const h of optionalCols) {
        const v = txt(h);
        if (v) opt[OPTIONAL_INVITATION_HEADERS[h]] = v;
      }

      const c = creators.get(creatorId);
      if (rowOk && c && c.standard != null && c.max != null && isValidEmail(c.email) && c.name) {
        out.push({
          row: r.row,
          position: out.length + 1,
          inviteId,
          creatorId,
          creatorName: c.name,
          creatorEmail: normalizeEmail(c.email),
          niche: c.niche,
          managerEmail: normalizeEmail(manager),
          campaign,
          deliverables,
          postDeadline: deadline,
          product: opt.product,
          brief: opt.brief,
          exclusivityTerms: opt.exclusivity,
          usageTerms: opt.usage,
          standardFeePaise: c.standard,
          maxFeePaise: c.max,
        });
      }
    }
  }

  if (errors.length) return { ok: false, errors, managerEmails: [...managerEmails] };
  return { ok: true, invitations: out, creatorCount: creators.size };
}
