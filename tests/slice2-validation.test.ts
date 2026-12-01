import { afterEach, describe, expect, it } from "vitest";
import { buildRoster, buildWorkbook, type CreatorSpec, type InvitationSpec } from "@/server/workbook/build";
import { parseWorkbook } from "@/server/workbook/parse";
import { harness, upload, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const C = (id: string, extra: Partial<CreatorSpec> = {}): CreatorSpec => ({ id, name: `Creator ${id}`, email: `${id.toLowerCase()}@creators.test`, standard: 10000, max: 14000, ...extra });
const I = (n: number, creator: string, extra: Partial<InvitationSpec> = {}): InvitationSpec => ({ invite: `INV-${String(n).padStart(3, "0")}`, creator, ...extra });

async function expectRejected(buffer: Buffer, ...fragments: string[]) {
  h = await harness();
  const res = await upload(h, buffer);
  expect(res.kind).toBe("invalid");
  if (res.kind !== "invalid") return [];
  const texts = res.errors.map((e) => e.text);
  for (const f of fragments) expect(texts.join("\n")).toContain(f);
  // Nothing went (or is queued) to any creator.
  const creatorMsgs = await h.db.query("select count(*)::int as c from messages where audience = 'CREATOR'");
  expect(Number(creatorMsgs.rows[0].c)).toBe(0);
  expect(h.mail.sent.filter((m) => m.to.endsWith("@creators.test"))).toHaveLength(0);
  expect((await h.db.query("select count(*)::int as c from runs")).rows[0].c).toBe(0);
  expect((await h.db.query("select count(*)::int as c from scheduled_actions")).rows[0].c).toBe(0);
  return res.errors;
}

describe("slice 2: whole-file validation (PDF failure cases)", () => {
  it("missing sheet", async () => {
    const wb = await buildWorkbook([{ name: "Creators", headers: ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"], rows: [["C001", "Riya", "r@creators.test", "Skin", 10000, 14000]] }]);
    const errs = await expectRejected(wb, 'Workbook — sheet "Invitations" is missing');
    expect(errs[0].correction).toContain("Add a sheet named");
  });

  it("repeated entries: the same creator twice in one campaign, or one email under two creator IDs (real upload of 2026-12-01)", async () => {
    const wb = await buildRoster(
      [C("C001"), C("C002", { email: "rinku@creators.test" }), C("C003", { email: "Rinku@Creators.test" })],
      [
        I(1, "C001", { campaign: "Glow Serum Launch" }),
        I(2, "C002", { campaign: "fashwash Launch", deliverables: "3 Reel and 9 Stories" }),
        I(3, "C002", { campaign: "fashwash  launch", deliverables: "2 REEL AND 9 STORIES" }),
        I(4, "C002", { campaign: "Night Cream Drop" }),
      ],
    );
    const errs = await expectRejected(
      wb,
      'Invitations, row 4 — creator C002 is invited to "fashwash  launch" twice (already on row 3 as INV-002)',
      "Creators, row 4 — email Rinku@Creators.test is repeated: it is already used by creator C002 on row 3",
    );
    expect(errs.find((e) => e.row === 4 && e.sheet === "Invitations")?.correction).toBe(
      "Keep one invitation per creator per campaign: delete this row, or merge its deliverables and deadline into row 3.",
    );
    // The same creator in a different campaign is allowed.
    expect(errs.some((e) => e.sheet === "Invitations" && e.row === 5)).toBe(false);
  });

  it("unknown creator ID, with the visible row number", async () => {
    const wb = await buildRoster([C("C001")], [I(1, "C001"), I(2, "C001"), I(3, "C009")]);
    await expectRejected(wb, "Invitations, row 4 — creator_id C009 does not exist in Creators.".replace(/\.$/, ""));
  });

  it("creator with no email", async () => {
    const wb = await buildRoster([C("C001"), C("C002", { email: null })], [I(1, "C001"), I(2, "C002")]);
    await expectRejected(wb, "Creators, row 3 — creator C002 has no email address", "Invitations, row 3 — creator C002 has no email address in Creators");
  });

  it("invitation with no manager email — errors still shown, notice only to reliable addresses", async () => {
    const wb = await buildRoster([C("C001"), C("C002")], [I(1, "C001"), I(2, "C002", { manager: null })]);
    await expectRejected(wb, "Invitations, row 3 — invitation INV-002 has no manager email");
    // The other row's manager address is reliable: exactly one validation notice to it.
    expect(h.mail.sent).toHaveLength(0); // queued only; dispatch happens in the background tick
    const notices = (await h.db.query("select to_addr, subject from messages where kind = 'VALIDATION_NOTICE'")).rows;
    expect(notices).toEqual([{ to_addr: "manager@glowleaf.test", subject: "Roster upload needs corrections: roster.xlsx" }]);
  });

  it("no manager address anywhere: errors returned to the uploader, no email at all", async () => {
    const wb = await buildRoster([C("C001")], [I(1, "C001", { manager: null })]);
    await expectRejected(wb, "has no manager email");
    expect((await h.db.query("select count(*)::int as c from messages")).rows[0].c).toBe(0);
  });

  it("one bad row after 14 valid rows blocks the entire upload", async () => {
    const creators = Array.from({ length: 15 }, (_, i) => C(`C${String(i + 1).padStart(3, "0")}`));
    const invs = creators.map((c, i) => I(i + 1, c.id));
    invs[14] = I(15, "C015", { deadline: "2026-02-30" });
    await expectRejected(await buildRoster(creators, invs), "Invitations, row 16 — post_deadline \"2026-02-30\" is not a real calendar date");
  });

  it("bad fees: negative, text shorthand, standard above max, too many decimals", async () => {
    const wb = await buildRoster(
      [C("C001", { standard: -5 }), C("C002", { standard: "10k" }), C("C003", { standard: 15000, max: 14000 }), C("C004", { max: 14000.555 }), C("C005", { max: "1,0,000" })],
      [I(1, "C001"), I(2, "C002"), I(3, "C003"), I(4, "C004"), I(5, "C005")],
    );
    await expectRejected(
      wb,
      "Creators, row 2 — standard_fee is negative",
      'Creators, row 3 — standard_fee "10k" is not a plain rupee amount',
      "Creators, row 4 — standard_fee is higher than max_fee",
      "Creators, row 5 — max_fee has more than two decimal places",
      "Creators, row 6 — max_fee \"1,0,000\" has ambiguous digit grouping",
    );
  });

  it("duplicate IDs in each sheet", async () => {
    const wb = await buildRoster([C("C001"), C("C001", { name: "Other" }), C("C002")], [I(1, "C002"), I(1, "C002")]);
    await expectRejected(wb, "Creators, row 2 — creator_id C001 is used more than once", "Creators, row 3 — creator_id C001 is used more than once", "Invitations, row 3 — invite_id INV-001 is used more than once");
  });

  it("invalid email addresses and missing headers are reported together", async () => {
    const wb = await buildWorkbook([
      { name: "Creators", headers: ["creator_id", "name", "email", "niche", "standard_fee"], rows: [["C001", "Riya", "not-an-email", "Skin", 10000]] },
      { name: "Invitations", headers: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"], rows: [["INV-001", "C001", "X", "Y", "2026-12-15", "boss@@glowleaf"]] },
    ]);
    await expectRejected(wb, 'Creators, row 1 — column "max_fee" is missing', 'manager_email "boss@@glowleaf" is not a valid email address');
  });

  it("not an xlsx at all", async () => {
    await expectRejected(Buffer.from("creator_id,name\nC001,Riya"), "could not be read as an Excel .xlsx file");
  });
});

describe("slice 2: what valid workbooks may look like", () => {
  it("accepts reordered headers, extra whitespace, leading zeros, Excel dates and ISO text dates", async () => {
    const wb = await buildWorkbook([
      {
        name: "Creators",
        headers: ["max_fee", " Name ", "email", "creator_id", "standard_fee", "niche"],
        rows: [
          [14000, "  Riya Kapoor ", " Riya@Creators.test ", "007", 10000, "Skincare"],
          [12000, "Arjun", "arjun@creators.test", "C002", "₹8,000", ""],
          [null, null, null, null, null, null],
        ],
        textColumns: ["creator_id"],
      },
      {
        name: "Invitations",
        headers: ["manager_email", "post_deadline", "deliverables", "campaign", "creator_id", "invite_id"],
        rows: [
          ["manager@glowleaf.test", new Date(Date.UTC(2026, 11, 15)), "1 Reel and 2 Stories", "Glow Serum Launch", "007", "INV-001"],
          ["manager@glowleaf.test", "2026-12-15", "1 Reel", "Glow Serum Launch", "C002", "INV-002"],
          [],
          [],
        ],
        textColumns: ["creator_id", "invite_id"],
      },
    ]);
    const r = await parseWorkbook(wb);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.invitations.map((i) => [i.inviteId, i.creatorId, i.creatorName, i.creatorEmail, i.postDeadline, i.standardFeePaise])).toEqual([
      ["INV-001", "007", "Riya Kapoor", "riya@creators.test", "2026-12-15", 1_000_000],
      ["INV-002", "C002", "Arjun", "arjun@creators.test", "2026-12-15", 800_000],
    ]);
  });

  it("deadline must be YYYY-MM-DD like the template: other formats are caught with the exact correction", async () => {
    const creators = [C("C001")];
    const wb = await buildRoster(creators, [
      I(1, "C001", { deadline: "20-12-2026" }),
      I(2, "C001", { deadline: "05/06/2026" }),
      I(3, "C001", { deadline: "15 December 2026" }),
      I(4, "C001", { deadline: "2026/12/20" }),
      I(5, "C001", { deadline: "2026-1-5" }),
      I(6, "C001", { deadline: "31-02-2026" }),
      I(7, "C001", { deadline: "next friday" }),
      I(8, "C001", { deadline: "2026-12-20" }),
    ]);
    const r = await parseWorkbook(wb);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const byRow = Object.fromEntries(r.errors.filter((e) => e.field === "post_deadline").map((e) => [e.row, e]));
    expect(byRow[2].message).toContain('"20-12-2026" is not in the YYYY-MM-DD format');
    expect(byRow[2].correction).toBe("If you mean 20 December 2026, write it as 2026-12-20.");
    expect(byRow[3].message).toContain("ambiguous: it could mean 5 June 2026 or 6 May 2026");
    expect(byRow[4].correction).toBe("If you mean 15 December 2026, write it as 2026-12-15.");
    expect(byRow[5].correction).toBe("If you mean 20 December 2026, write it as 2026-12-20.");
    expect(byRow[6].correction).toBe("If you mean 5 January 2026, write it as 2026-01-05.");
    expect(byRow[7].message).toContain('"31-02-2026" is not a real calendar date');
    expect(byRow[8].message).toContain('"next friday" is not a date');
    expect(byRow[9]).toBeUndefined(); // 2026-12-20 is fine
    // Every bad deadline is reported.
    expect(r.errors.filter((e) => e.field === "post_deadline")).toHaveLength(7);
  });

  it("an Excel date cell shown as dd-mm-yyyy (the real upload of 2026-12-01) is caught, not silently accepted", async () => {
    const { buildWorkbook } = await import("@/server/workbook/build");
    const wb = await buildWorkbook([
      { name: "Creators", headers: ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"], rows: [["C002", "rinku", "rinku@creators.test", "skincare", 14000, 25000]] },
      {
        name: "Invitations",
        headers: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
        rows: [["INV-003", "C002", "fashwash Launch", "2 REEL AND 9 STORIES", new Date(Date.UTC(2026, 11, 20)), "manager@glowleaf.test"]],
        dateFormat: "mm-dd-yy", // Excel's built-in short date, shown as 20-12-2026 on an Indian-locale computer
      },
    ]);
    const r = await parseWorkbook(wb);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0].message).toBe("post_deadline is formatted as an Excel date, not written as YYYY-MM-DD like the template (Excel shows the same date as 20-12-2026 on some computers and 12-20-2026 on others)");
    expect(r.errors[0].correction).toBe("If you mean 20 December 2026, type it as text: 2026-12-20 (start the cell with an apostrophe, '2026-12-20, or format the column as Text).");
  });

  it("does not reject the supplied example because its date might be in the past", async () => {
    const wb = await buildRoster([C("C001")], [I(1, "C001", { deadline: "2020-01-15" })]);
    const r = await parseWorkbook(wb);
    expect(r.ok).toBe(true);
  });

  it("uses optional product/brief columns verbatim only when present", async () => {
    const wb = await buildRoster([C("C001")], [I(1, "C001", { extra: { product: "Glow Serum 30 ml", usage_rights: "Organic posting only; no paid ad usage" } })], ["product", "usage_rights"]);
    const r = await parseWorkbook(wb);
    expect(r.ok && r.invitations[0]).toMatchObject({ product: "Glow Serum 30 ml", usageTerms: "Organic posting only; no paid ad usage", exclusivityTerms: null, brief: null });
  });
});

describe("slice 2: submission retries vs new campaigns", () => {
  it("a retried submission (same key) never starts outreach twice; an identical file needs a deliberate new campaign", async () => {
    h = await harness();
    const wb = await buildRoster([C("C001")], [I(1, "C001")]);
    const a = await upload(h, wb, { key: "submission-aaaaaaaaaaaa" });
    const b = await upload(h, wb, { key: "submission-aaaaaaaaaaaa" });
    expect(a.kind).toBe("created");
    expect(b.kind).toBe("existing");
    if (a.kind === "created" && b.kind === "existing") expect(b.accessToken).toBe(a.accessToken);
    // Concurrent double-click with the same key.
    const [c1, c2] = await Promise.all([upload(h, wb, { key: "submission-bbbbbbbbbbbb", confirmNew: true }), upload(h, wb, { key: "submission-bbbbbbbbbbbb", confirmNew: true })]);
    expect([c1.kind, c2.kind].sort()).toEqual(["created", "existing"]);
    // Same file, new key, no confirmation → offered the earlier run instead.
    const d = await upload(h, wb, { key: "submission-cccccccccccc" });
    expect(d.kind).toBe("recent_duplicate");
    expect(h.mail.to("c001@creators.test")).toHaveLength(2); // run A + deliberate run C
  });
});
