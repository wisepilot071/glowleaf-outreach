import crypto from "node:crypto";
import { addMinutes, type FakeClock } from "../clock";
import type { TestTransport } from "../mail/test-transport";
import { buildRoster, MIXED_CREATORS, MIXED_INVITATIONS } from "../workbook/build";
import type { Ctx } from "./context";
import { processDue } from "./scheduler";
import { injectReply } from "./testkit";
import { submitRoster } from "./upload";
import { getRunView, type RunView } from "./view";

/**
 * The full branching campaign, driven through the production parser, interpreter,
 * decision rules, scheduler handlers and email rendering, with a fake mailbox and clock.
 */
export interface ScenarioStep {
  at: number; // minutes after upload
  inviteId?: string;
  text?: string;
  note: string;
}

export const MIXED_STEPS: ScenarioStep[] = [
  { at: 4, inviteId: "INV-001", text: "Yes, happy to take this on!", note: "immediate acceptance" },
  { at: 6, inviteId: "INV-002", text: "Hi! Could you do ₹11,000 for this?", note: "asks within the cap" },
  { at: 8, inviteId: "INV-003", text: "My rate for this is 20k.", note: "asks above the cap: first raised offer" },
  { at: 9, inviteId: "INV-004", text: "₹9,000 is fine if you can also use my reel in paid ads for three months.", note: "uncovered ad-usage request" },
  { at: 11, inviteId: "INV-005", text: "hmm, maybe?", note: "unclear" },
  { at: 12, inviteId: "INV-007", text: "Please stop emailing me.", note: "global opt-out" },
  { at: 14, inviteId: "INV-003", text: "That's still too low for me.", note: "turns down the first raised offer: second raised offer" },
  { at: 15, inviteId: "INV-002", text: "Yes, deal.", note: "accepts the ₹11,000 offer" },
  { at: 18, inviteId: "INV-003", text: "Still need 20,000, sorry.", note: "still above the cap: the maximum, once" },
  { at: 22, inviteId: "INV-003", text: "No, I really need 20,000.", note: "insists above the cap after the maximum" },
  { at: 20, inviteId: "INV-005", text: "not sure, possibly", note: "still unclear after clarification" },
  { at: 45, note: "reminder time (INV-006 has said nothing)" },
  { at: 105, note: "reporting cutoff" },
];

export const EXPECTED_MIXED_SUMMARY = [
  "INV-001 | CONFIRMED | 10000",
  "INV-002 | CONFIRMED | 11000",
  "INV-003 | DECLINED | -",
  "INV-004 | ESCALATED | -",
  "INV-005 | DECLINED | -",
  "INV-006 | NO_RESPONSE | -",
  "INV-007 | DECLINED | -",
].join("\n");

/** Creator emails expected per invitation (opening + follow-ups). */
export const EXPECTED_CREATOR_SENDS: Record<string, string[]> = {
  "INV-001": ["OPENING", "AGREEMENT"],
  "INV-002": ["OPENING", "OFFER", "AGREEMENT"],
  "INV-003": ["OPENING", "STEP_OFFER", "STEP_OFFER", "COUNTER_MAX", "POLITE_DECLINE"],
  "INV-004": ["OPENING"],
  "INV-005": ["OPENING", "CLARIFY"],
  "INV-006": ["OPENING", "REMINDER"],
  "INV-007": ["OPENING"],
};

export interface ScenarioResult {
  runToken: string;
  view: RunView;
  log: string[];
}

export async function runMixedScenario(ctx: Ctx & { clock: FakeClock; transport: TestTransport }, onLog: (line: string) => void = () => {}): Promise<ScenarioResult> {
  const log: string[] = [];
  const say = (s: string) => {
    log.push(s);
    onLog(s);
  };
  const t0 = ctx.clock.now();
  const wb = await buildRoster(MIXED_CREATORS, MIXED_INVITATIONS);
  const up = await submitRoster(ctx, { buffer: wb, fileName: "mixed-campaign.xlsx", submissionKey: crypto.randomUUID() });
  if (up.kind !== "created") throw new Error(`upload was ${up.kind}`);
  await processDue(ctx);
  say(`T+0   upload accepted: ${up.invitationCount} invitations; ${ctx.transport.sent.length} opening emails accepted by the test mailbox`);
  for (const step of MIXED_STEPS) {
    ctx.clock.set(addMinutes(t0, step.at));
    if (step.inviteId && step.text) {
      const r = await injectReply(ctx, { runToken: up.accessToken, inviteId: step.inviteId, text: step.text });
      await processDue(ctx);
      say(`T+${String(step.at).padEnd(4)}${step.inviteId} replies "${step.text}" → ${r.status === "processed" ? r.outcome : r.status} (${step.note})`);
    } else {
      const rep = await processDue(ctx);
      say(`T+${String(step.at).padEnd(4)}${step.note}: reminders ${rep.reminders}, cutoffs ${rep.cutoffs}, sent ${rep.dispatch.sent}`);
    }
  }
  const view = await getRunView(ctx, up.accessToken);
  if (!view) throw new Error("run vanished");
  return { runToken: up.accessToken, view, log };
}
