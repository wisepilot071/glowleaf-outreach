import { afterEach, describe, expect, it } from "vitest";
import { EXPECTED_CREATOR_SENDS, EXPECTED_MIXED_SUMMARY, runMixedScenario } from "@/server/service/mixed-scenario";
import { getRunView } from "@/server/service/view";
import { buildRoster } from "@/server/workbook/build";
import { harness, reply, summaryOf, upload, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

describe("slice 7: full mixed run", () => {
  it("seven branches end in the exact summary, subjects and send counts", async () => {
    h = await harness();
    const { view, runToken } = await runMixedScenario(h.ctx as never);

    const summaries = summaryOf(h);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].subject).toBe("Creator outreach summary");
    expect(summaries[0].text).toBe(EXPECTED_MIXED_SUMMARY);
    expect(view.summaries[0].status).toBe("SENT");

    const escalations = h.mail.to("manager@glowleaf.test").filter((m) => m.subject.startsWith("ESCALATION"));
    expect(escalations.map((m) => m.subject)).toEqual(["ESCALATION [INV-004]"]);
    // Manager receives exactly: one escalation, one summary.
    expect(h.mail.to("manager@glowleaf.test")).toHaveLength(2);

    const rows = (
      await h.db.query(
        "select i.invite_id, m.kind, m.subject from messages m join invitations i on i.id = m.invitation_id where m.direction = 'OUT' and m.audience = 'CREATOR' and m.status = 'SENT' order by m.seq",
      )
    ).rows as { invite_id: string; kind: string; subject: string }[];
    for (const [inv, kinds] of Object.entries(EXPECTED_CREATOR_SENDS)) {
      const mine = rows.filter((r) => r.invite_id === inv);
      expect(mine.map((r) => r.kind), inv).toEqual(kinds);
      for (const r of mine) expect(r.subject.startsWith(`[${inv}] `)).toBe(true);
    }
    // Transport count equals persisted sends: no hidden extra mail.
    expect(h.mail.sent).toHaveLength(rows.length + 2);
    // Nothing went to the opted-out creator after the stop.
    expect(h.mail.to("zoya@creators.test")).toHaveLength(1);
    expect(view.invitations.find((i) => i.inviteId === "INV-007")?.finalReason).toBe("opted out");
    expect(view.status).toBe("COMPLETE");
    expect(runToken.length).toBeGreaterThanOrEqual(32);
  });

  it("mixed managers: one summary each containing only their invitations; scoped links show only theirs", async () => {
    h = await harness();
    const wb = await buildRoster(
      [
        { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 },
        { id: "C002", name: "Arjun Mehta", email: "arjun@creators.test", standard: 8000, max: 12000 },
        { id: "C003", name: "Sana Iyer", email: "sana@creators.test", standard: 9000, max: 13000 },
      ],
      [
        { invite: "INV-001", creator: "C001", manager: "neha@glowleaf.test" },
        { invite: "INV-002", creator: "C002", manager: "omar@glowleaf.test" },
        { invite: "INV-003", creator: "C003", manager: "neha@glowleaf.test" },
      ],
    );
    const res = await upload(h, wb);
    if (res.kind !== "created") throw new Error(res.kind);
    await reply(h, res.accessToken, "INV-001", "Yes!");
    await reply(h, res.accessToken, "INV-002", "No thanks");
    await reply(h, res.accessToken, "INV-003", "I can do it for 12,500.");
    expect(summaryOf(h, "neha@glowleaf.test").map((m) => m.text)).toEqual(["INV-001 | CONFIRMED | 10000\nINV-003 | CONFIRMED | 12500"]);
    expect(summaryOf(h, "omar@glowleaf.test").map((m) => m.text)).toEqual(["INV-002 | DECLINED | -"]);

    const full = await getRunView(h.ctx, res.accessToken);
    expect(full?.managerLinks).toHaveLength(2);
    const omarLink = full!.managerLinks.find((l) => l.manager === "omar@glowleaf.test")!;
    const omarView = await getRunView(h.ctx, omarLink.token);
    expect(omarView?.scope).toBe("manager");
    expect(omarView?.invitations.map((i) => i.inviteId)).toEqual(["INV-002"]);
    expect(omarView?.summaries.map((s) => s.manager)).toEqual(["omar@glowleaf.test"]);
    expect(omarView?.managerLinks).toEqual([]);
    expect(JSON.stringify(omarView)).not.toContain("riya@creators.test");
    // Unknown or short tokens reveal nothing.
    expect(await getRunView(h.ctx, "not-a-real-token-123456")).toBeNull();
    expect(await getRunView(h.ctx, "")).toBeNull();
  });
});
