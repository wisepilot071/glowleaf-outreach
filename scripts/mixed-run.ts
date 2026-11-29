/**
 * npm run demo:mixed
 * Reproduces the full branching campaign locally: embedded Postgres, test mailbox,
 * controllable clock — and the production parser, interpreter, rules, scheduler and templates.
 */
import { FakeClock } from "../src/server/clock";
import { migrate } from "../src/server/db/migrate";
import { createPgliteDb } from "../src/server/db/pglite";
import { rulesInterpreter } from "../src/server/engine/interpret";
import { TestTransport } from "../src/server/mail/test-transport";
import { DEFAULT_CONFIG } from "../src/server/service/context";
import { EXPECTED_CREATOR_SENDS, EXPECTED_MIXED_SUMMARY, runMixedScenario } from "../src/server/service/mixed-scenario";

async function main() {
  const db = await createPgliteDb();
  await migrate(db);
  const clock = new FakeClock("2026-11-29T04:30:00.000Z");
  const mail = new TestTransport();
  const ctx = { db, clock, transport: mail, interpreter: rulesInterpreter, config: DEFAULT_CONFIG };

  console.log("Glowleaf mixed campaign (simulated mailbox and clock)\n");
  const { view } = await runMixedScenario(ctx, (l) => console.log(l));

  const summary = mail.sent.filter((m) => m.subject === "Creator outreach summary");
  const escalations = mail.sent.filter((m) => m.subject.startsWith("ESCALATION"));
  console.log("\nManager emails:");
  for (const e of escalations) console.log(`  ${e.subject} → ${e.to}`);
  for (const s of summary) console.log(`  ${s.subject} → ${s.to}\n${s.text.split("\n").map((l) => "    " + l).join("\n")}`);

  const rows = (
    await db.query<{ invite_id: string; kind: string }>(
      "select i.invite_id, m.kind from messages m join invitations i on i.id = m.invitation_id where m.direction='OUT' and m.audience='CREATOR' and m.status='SENT' order by m.seq",
    )
  ).rows;
  let ok = summary.length === 1 && summary[0].text === EXPECTED_MIXED_SUMMARY && escalations.length === 1 && escalations[0].subject === "ESCALATION [INV-004]";
  console.log("\nCreator emails per invitation:");
  for (const [inv, kinds] of Object.entries(EXPECTED_CREATOR_SENDS)) {
    const got = rows.filter((r) => r.invite_id === inv).map((r) => r.kind);
    const match = JSON.stringify(got) === JSON.stringify(kinds);
    ok &&= match;
    console.log(`  ${inv}: ${got.join(", ")} ${match ? "✓" : `✗ expected ${kinds.join(", ")}`}`);
  }
  const deliveredAt = view.summaries[0]?.sentAt;
  const minutes = deliveredAt ? (new Date(deliveredAt).getTime() - new Date(view.receivedAt).getTime()) / 60000 : NaN;
  console.log(`\nSummary accepted by the test mailbox ${minutes} minutes after upload (target ≤ 120).`);
  console.log(ok ? "\nRESULT: PASS — every line, subject and send count matches." : "\nRESULT: FAIL");
  await db.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
