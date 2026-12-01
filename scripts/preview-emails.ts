/** npx tsx scripts/preview-emails.ts — prints every creator email template for a sample invitation. */
import { renderAgreement, renderClarify, renderCounterMax, renderOffer, renderStepOffer, renderOpening, renderPoliteDecline, renderReminder } from "../src/server/engine/render";
import type { Brief } from "../src/server/engine/types";

const b: Brief = {
  inviteId: "INV-001",
  creatorName: "Riya Kapoor",
  niche: "Skincare",
  campaign: "Glow Serum Launch",
  deliverables: "1 Reel and 2 Stories",
  postDeadline: "2026-12-15",
  product: null,
  brief: null,
  exclusivityTerms: null,
  usageTerms: null,
};
const R = (n: number) => n * 100;
const show = (title: string, r: { subject: string; body: string }) => console.log(`\n=== ${title} ===\nSubject: ${r.subject}\n\n${r.body}`);

show("Opening", renderOpening(b, R(10000)));
show("Reminder (T+45)", renderReminder(b, R(10000)));
show("Offer (creator asked ₹12,000)", renderOffer(b, R(12000)));
show("Raised offer, step 1 (creator asked ₹18,000)", renderStepOffer(b, R(12000), 1, undefined, R(18000)));
show("Raised offer, step 2 (creator said no)", renderStepOffer(b, R(13000), 2, undefined, null));
show("Maximum after the raised offers", renderCounterMax(b, R(14000), undefined, R(18000), "AFTER_STEPS"));
show("Maximum, small gap (creator asked ₹15,000)", renderCounterMax(b, R(14000), undefined, R(15000), "CLOSE"));
show("Maximum, large gap (creator asked ₹20,000)", renderCounterMax(b, R(14000), undefined, R(20000), "DIRECT"));
show("Clarification", renderClarify(b, R(10000), "the reply is non-committal"));
show("Agreement", renderAgreement(b, R(14000)));
show("Polite decline", renderPoliteDecline(b, R(14000)));
