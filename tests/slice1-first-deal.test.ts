import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoster } from "@/server/workbook/build";
import { advanceTo, harness, reply, state, summaryOf, upload, view, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => { await h?.close(); });

describe("slice 1: first complete deal", () => {
  it("parses the supplied template shape, sends ₹10,000, receives yes, reports CONFIRMED 10000", async () => {
    h = await harness();
    // Synthetic copy of the supplied template row (same sheet names, headers, text-formatted cells).
    const wb = await buildRoster(
      [{ id: "C001", name: "Riya Kapoor", email: "riya.kapoor@creators.test", standard: 10000, max: 14000 }],
      [{ invite: "INV-001", creator: "C001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", deadline: "2026-12-15", manager: "manager@glowleaf.test" }],
    );
    const res = await upload(h, wb, { fileName: "Copy of Glowleaf_Input_Template.xlsx" });
    expect(res.kind).toBe("created");
    if (res.kind !== "created") return;

    const sent = h.mail.to("riya.kapoor@creators.test");
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("[INV-001] Glow Serum Launch");
    expect(sent[0].text).toContain(
      "Hi Riya,\n\nGlowleaf would love to work with you on Glow Serum Launch. The fee is ₹10,000 for 1 Reel and 2 Stories, to be posted by 15 December 2026.",
    );
    expect(sent[0].text).toContain("Can you confirm that you're happy to take this on for ₹10,000?");
    expect(sent[0].text).not.toContain("14,000");
    expect(sent[0].replyTo).toMatch(/^reply\+[A-Za-z0-9_-]+@inbound\.glowleaf\.test$/);
    expect((await state(h, res.accessToken, "INV-001")).state).toBe("AWAITING_FIRST_REPLY");

    h.clock.set("2026-11-29T04:42:00.000Z");
    await reply(h, res.accessToken, "INV-001", "Yes\n\nOn Sun, 29 Nov 2026 at 10:00, Glowleaf <x@glowleaf.test> wrote:\n> Can you confirm…");

    const inv = await state(h, res.accessToken, "INV-001");
    expect(inv.state).toBe("CONFIRMED");
    expect(inv.acceptedFee).toBe("₹10,000");
    expect(inv.acceptanceEvidence).toBe("Yes");

    const summary = summaryOf(h);
    expect(summary).toHaveLength(1);
    expect(summary[0].text).toBe("INV-001 | CONFIRMED | 10000");
    // Agreement email to the creator, same bracketed subject.
    expect(h.mail.to("riya.kapoor@creators.test").map((m) => m.subject)).toEqual(["[INV-001] Glow Serum Launch", "[INV-001] Glow Serum Launch"]);

    // Persisted outbound records match what the transport accepted.
    const out = (await h.db.query("select kind, status, to_addr, subject, body_text from messages where direction = 'OUT' order by seq")).rows;
    expect(out.map((r) => `${r.kind}:${r.status}`)).toEqual(["OPENING:SENT", "AGREEMENT:SENT", "SUMMARY:SENT"]);
    const v = await view(h, res.accessToken);
    expect(v.status).toBe("COMPLETE");
    expect(v.summaries[0].status).toBe("SENT");

    // Nothing further happens later: no reminder, no second summary.
    await advanceTo(h, 200);
    expect(summaryOf(h)).toHaveLength(1);
    expect(h.mail.to("riya.kapoor@creators.test")).toHaveLength(2);
  });

  it("accepts the real supplied workbook file when present locally (not committed)", async () => {
    const p = path.join(__dirname, "..", "fixtures", "private", "Copy of Glowleaf_Input_Template.xlsx");
    if (!fs.existsSync(p)) return;
    const { parseWorkbook } = await import("@/server/workbook/parse");
    const r = await parseWorkbook(fs.readFileSync(p));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.invitations[0]).toMatchObject({
      inviteId: "INV-001",
      creatorId: "C001",
      creatorName: "Riya Kapoor",
      campaign: "Glow Serum Launch",
      deliverables: "1 Reel and 2 Stories",
      postDeadline: "2026-12-15",
      standardFeePaise: 1_000_000,
      maxFeePaise: 1_400_000,
    });
  });
});
