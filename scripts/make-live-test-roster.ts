/**
 * npx tsx scripts/make-live-test-roster.ts <creator-address> [INVITE-ID] [manager-address] [creator-name]
 * Writes fixtures/private/live-test.xlsx (git-ignored): one invitation to a controlled
 * creator address, reporting to the manager address (defaults to the creator address).
 */
import fs from "node:fs";
import path from "node:path";
import { buildRoster } from "../src/server/workbook/build";

async function main() {
  const creator = process.argv[2];
  const inviteId = process.argv[3] || "LIVE-001";
  const manager = process.argv[4] || creator;
  const name = process.argv[5] || "Live Test Creator";
  if (!creator || !creator.includes("@") || !manager.includes("@")) throw new Error("usage: make-live-test-roster.ts <creator-address> [INVITE-ID] [manager-address] [creator-name]");
  const out = path.join(__dirname, "..", "fixtures", "private", "live-test.xlsx");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const b = await buildRoster(
    [{ id: "C001", name, email: creator, standard: 10000, max: 14000 }],
    [{ invite: inviteId, creator: "C001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", deadline: "2026-12-15", manager }],
  );
  fs.writeFileSync(out, b);
  console.log(`wrote ${out} (${b.length} bytes)`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
