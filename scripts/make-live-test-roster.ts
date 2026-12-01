/**
 * npx tsx scripts/make-live-test-roster.ts you@example.com [INVITE-ID]
 * Writes fixtures/private/live-test.xlsx (git-ignored): one invitation where the
 * creator and the manager are both the given controlled address.
 */
import fs from "node:fs";
import path from "node:path";
import { buildRoster } from "../src/server/workbook/build";

async function main() {
  const me = process.argv[2];
  const inviteId = process.argv[3] || "LIVE-001";
  if (!me || !me.includes("@")) throw new Error("usage: make-live-test-roster.ts <your-address>");
  const out = path.join(__dirname, "..", "fixtures", "private", "live-test.xlsx");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const b = await buildRoster(
    [{ id: "C001", name: "Live Test Creator", email: me, standard: 10000, max: 14000 }],
    [{ invite: inviteId, creator: "C001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", deadline: "2026-12-15", manager: me }],
  );
  fs.writeFileSync(out, b);
  console.log(`wrote ${out} (${b.length} bytes)`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
