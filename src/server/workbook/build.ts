import ExcelJS from "exceljs";

/** Builds synthetic roster workbooks for tests, fixtures and the demo. */
export type CellValue = string | number | Date | null | undefined;

export interface SheetSpec {
  name: string;
  headers: string[];
  rows: CellValue[][];
  /** Formats as Excel text ("@") to mirror the supplied template. */
  textColumns?: string[];
  /** Number format for Date cells (default yyyy-mm-dd, which displays like the template). */
  dateFormat?: string;
}

export async function buildWorkbook(sheets: SheetSpec[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow(s.headers);
    for (const r of s.rows) {
      const row = ws.addRow(r.map((v) => (v === undefined ? null : v)));
      row.eachCell((cell, col) => {
        const h = s.headers[col - 1];
        if (s.textColumns?.includes(h) && typeof cell.value === "string") cell.numFmt = "@";
        if (cell.value instanceof Date) cell.numFmt = s.dateFormat ?? "yyyy-mm-dd";
      });
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface CreatorSpec {
  id: string;
  name: string;
  email: CellValue;
  niche?: string;
  standard: CellValue;
  max: CellValue;
}

export interface InvitationSpec {
  invite: string;
  creator: string;
  campaign?: string;
  deliverables?: string;
  deadline?: CellValue;
  manager?: CellValue;
  extra?: Record<string, CellValue>;
}

export async function buildRoster(creators: CreatorSpec[], invitations: InvitationSpec[], extraInvitationHeaders: string[] = []): Promise<Buffer> {
  return buildWorkbook([
    {
      name: "Creators",
      headers: ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"],
      rows: creators.map((c) => [c.id, c.name, c.email, c.niche ?? "Skincare", c.standard, c.max]),
      textColumns: ["creator_id", "name", "email", "niche"],
    },
    {
      name: "Invitations",
      headers: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email", ...extraInvitationHeaders],
      rows: invitations.map((i) => [
        i.invite,
        i.creator,
        i.campaign ?? "Glow Serum Launch",
        i.deliverables ?? "1 Reel and 2 Stories",
        i.deadline === undefined ? "2026-12-15" : i.deadline,
        i.manager === undefined ? "manager@glowleaf.test" : i.manager,
        ...extraInvitationHeaders.map((h) => i.extra?.[h] ?? null),
      ]),
      textColumns: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
    },
  ]);
}

/** The mixed scenario used by `npm run demo:mixed` and the full-run test. Synthetic addresses only. */
export const MIXED_CREATORS: CreatorSpec[] = [
  { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 },
  { id: "C002", name: "Arjun Mehta", email: "arjun@creators.test", standard: 8000, max: 12000 },
  { id: "C003", name: "Sana Iyer", email: "sana@creators.test", standard: 12000, max: 15000 },
  { id: "C004", name: "Kabir Shah", email: "kabir@creators.test", standard: 9000, max: 13000 },
  { id: "C005", name: "Meera Nair", email: "meera@creators.test", standard: 7000, max: 10000 },
  { id: "C006", name: "Dev Rao", email: "dev@creators.test", standard: 11000, max: 14000 },
  { id: "C007", name: "Zoya Khan", email: "zoya@creators.test", standard: 10000, max: 13000 },
];

export const MIXED_INVITATIONS: InvitationSpec[] = MIXED_CREATORS.map((c, i) => ({ invite: `INV-00${i + 1}`, creator: c.id }));
