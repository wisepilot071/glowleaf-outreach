/** npm run fixtures — writes synthetic roster workbooks (no real people) to fixtures/ and public/. */
import fs from "node:fs";
import path from "node:path";
import { buildRoster, MIXED_CREATORS, MIXED_INVITATIONS } from "../src/server/workbook/build";

async function main() {
  const root = path.join(__dirname, "..");
  const out = (p: string, b: Buffer) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, b);
    console.log("wrote", path.relative(root, p));
  };

  // Blank template with the verified sheet names and headers, plus the case's sample row.
  const template = await buildRoster(
    [{ id: "C001", name: "Riya Kapoor", email: "riya.kapoor@example.com", niche: "Skincare", standard: 10000, max: 14000 }],
    [{ invite: "INV-001", creator: "C001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", deadline: "2026-12-15", manager: "manager@example.com" }],
  );
  out(path.join(root, "public", "glowleaf-roster-template.xlsx"), template);

  out(path.join(root, "fixtures", "mixed-campaign.xlsx"), await buildRoster(MIXED_CREATORS, MIXED_INVITATIONS));
  out(
    path.join(root, "fixtures", "invalid-four-pdf-cases.xlsx"),
    await buildRoster(
      [
        { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 },
        { id: "C002", name: "Arjun Mehta", email: null, standard: 8000, max: 12000 },
      ],
      [
        { invite: "INV-001", creator: "C001" },
        { invite: "INV-002", creator: "C002" },
        { invite: "INV-003", creator: "C009" },
        { invite: "INV-004", creator: "C001", manager: null },
      ],
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
