import { formatInr, formatPlain, type Paise } from "../money";
import type { Brief, FactualTopic, Outcome, RightsTopic } from "./types";

export interface Rendered {
  subject: string;
  body: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-15" → "15 December 2026", without any timezone conversion. */
export function formatDeadline(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function creatorSubject(b: Brief): string {
  return `[${b.inviteId}] ${b.campaign}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export interface Signature {
  brandName: string;
  signOff: string;
}

export const DEFAULT_SIGNATURE: Signature = { brandName: "Glowleaf", signOff: "Glowleaf Partnerships" };

function footer(sig: Signature): string {
  return `Thanks,\n${sig.signOff}\n\nIf you'd prefer not to hear from ${sig.brandName} about collaborations, reply "stop" and we won't email you again.`;
}

function packageLine(b: Brief, fee: Paise): string {
  return `${formatInr(fee)} for ${b.deliverables}, to be posted by ${formatDeadline(b.postDeadline)}`;
}

function extras(b: Brief): string {
  const lines: string[] = [];
  if (b.product) lines.push(`Product: ${b.product}`);
  if (b.brief) lines.push(`Brief: ${b.brief}`);
  return lines.length ? `\n\n${lines.join("\n")}` : "";
}

function confirmQuestion(fee: Paise): string {
  return `Can you confirm that you're happy to take this on for ${formatInr(fee)}?`;
}

export function renderOpening(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `${sig.brandName} would love to work with you on ${b.campaign}. The fee is ${formatInr(fee)} for ${b.deliverables}, to be posted by ${formatDeadline(b.postDeadline)}.` +
      extras(b) +
      `\n\n${confirmQuestion(fee)}\n\n` +
      footer(sig),
  };
}

export function renderReminder(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `Just following up on ${sig.brandName}'s invitation for ${b.campaign}: ${packageLine(b, fee)}.\n\n` +
      `${confirmQuestion(fee)}\n\n` +
      footer(sig),
  };
}

export function renderOffer(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `Thanks for getting back to us. ${sig.brandName} can offer ${packageLine(b, fee)}.\n\n` +
      `${confirmQuestion(fee)} A simple yes is enough.\n\n` +
      footer(sig),
  };
}

export function renderCounterMax(b: Brief, max: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `Thanks for letting us know. The most ${sig.brandName} can offer for this campaign is ${packageLine(b, max)}.\n\n` +
      `${confirmQuestion(max)}\n\n` +
      footer(sig),
  };
}

export function renderPoliteDecline(b: Brief, max: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `Thank you for considering ${b.campaign}. ${formatInr(max)} is the most we can offer for this campaign, so we won't be able to go ahead this time. We'd be glad to work with you on a future campaign.\n\n` +
      footer(sig),
  };
}

export function renderClarify(b: Brief, fee: Paise, reason: string, sig = DEFAULT_SIGNATURE): Rendered {
  const lead = /single total fee|more than one fee/.test(reason)
    ? "We need one total fee for the whole package, so we want to be sure we've understood you."
    : /deliverables or deadline/.test(reason)
      ? `We can only offer the package as briefed, so we want to be sure we've understood you.`
      : "We want to be sure we've understood you correctly.";
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `Thanks for your reply. ${lead}\n\n` +
      `Will you take on ${b.deliverables}, to be posted by ${formatDeadline(b.postDeadline)}, for ${formatInr(fee)} in total? Please reply yes or no.\n\n` +
      footer(sig),
  };
}

export function renderAnswer(b: Brief, fee: Paise, topic: FactualTopic, sig = DEFAULT_SIGNATURE): Rendered {
  let answer: string;
  switch (topic) {
    case "DEADLINE":
      answer = `The posting deadline is ${formatDeadline(b.postDeadline)}.`;
      break;
    case "DELIVERABLES":
      answer = `The deliverables are: ${b.deliverables}.`;
      break;
    case "FEE":
      answer = `The fee on offer is ${formatInr(fee)} for the full package.`;
      break;
    case "PRODUCT":
    case "CAMPAIGN":
      answer = b.product || b.brief
        ? `The campaign is ${b.campaign}.${b.product ? ` Product: ${b.product}.` : ""}${b.brief ? ` Brief: ${b.brief}` : ""}`
        : `The campaign is ${b.campaign}. The brief we have doesn't include further product details.`;
      break;
  }
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `${answer}\n\n` +
      `To recap: ${packageLine(b, fee)}. ${confirmQuestion(fee)}\n\n` +
      footer(sig),
  };
}

const TOPIC_LABEL: Record<RightsTopic, string> = { EXCLUSIVITY: "exclusivity", AD_USAGE: "using your content in ads" };

export function renderAnswerTerms(b: Brief, fee: Paise, topics: RightsTopic[], sig = DEFAULT_SIGNATURE): Rendered {
  const lines = topics.map((t) => {
    const term = t === "EXCLUSIVITY" ? b.exclusivityTerms ?? b.brief : b.usageTerms ?? b.brief;
    return `On ${TOPIC_LABEL[t]}, the brief says: ${term}`;
  });
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `${lines.join("\n")}\n\n` +
      `On those terms: ${packageLine(b, fee)}. ${confirmQuestion(fee)}\n\n` +
      footer(sig),
  };
}

export function renderAgreement(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `Hi ${firstName(b.creatorName)},\n\n` +
      `Thank you, that's confirmed: ${packageLine(b, fee)}. The ${sig.brandName} team will be in touch about next steps.\n\n` +
      footer(sig),
  };
}

export interface EscalationInput {
  brief: Brief;
  creatorId: string;
  creatorEmail: string;
  feeUnderDiscussion: Paise | null;
  standardFee: Paise;
  maxFee: Paise;
  creatorWords: string;
  topics: RightsTopic[];
}

const DECISION_LABEL: Record<RightsTopic, string> = {
  EXCLUSIVITY: "exclusivity (the creator not working with other brands)",
  AD_USAGE: "reuse of the creator's content in paid ads",
};

export function escalationSubject(inviteId: string): string {
  return `ESCALATION [${inviteId}]`;
}

export function renderRightsEscalation(e: EscalationInput): Rendered {
  const b = e.brief;
  const topics = e.topics.map((t) => DECISION_LABEL[t]).join(" and ");
  return {
    subject: escalationSubject(b.inviteId),
    body:
      `A creator has asked about ${topics}, which the brief does not cover. Nothing has been agreed or refused, and automated negotiation for this invitation has stopped.\n\n` +
      `Invitation: ${b.inviteId}\n` +
      `Creator: ${b.creatorName} (${e.creatorId}) <${e.creatorEmail}>\n` +
      `Campaign: ${b.campaign}\n` +
      `Deliverables: ${b.deliverables}\n` +
      `Posting deadline: ${formatDeadline(b.postDeadline)}\n` +
      `Fee under discussion: ${e.feeUnderDiscussion != null ? formatInr(e.feeUnderDiscussion) : "not stated"} (standard ${formatInr(e.standardFee)}, approved maximum ${formatInr(e.maxFee)})\n\n` +
      `Creator's words:\n"${e.creatorWords}"\n\n` +
      `Decision needed: whether ${"Glowleaf"} grants ${topics} for this collaboration, and on what terms. Please reply to the creator directly at ${e.creatorEmail}.`,
  };
}

export function renderDeliveryEscalation(b: Brief, creatorId: string, creatorEmail: string, problem: string): Rendered {
  return {
    subject: escalationSubject(b.inviteId),
    body:
      `An email to this creator could not be delivered, so there is no outcome to report for this invitation and nothing has been agreed.\n\n` +
      `Invitation: ${b.inviteId}\n` +
      `Creator: ${b.creatorName} (${creatorId}) <${creatorEmail}>\n` +
      `Campaign: ${b.campaign}\n` +
      `Deliverables: ${b.deliverables}\n` +
      `Posting deadline: ${formatDeadline(b.postDeadline)}\n` +
      `Delivery state: ${problem}\n\n` +
      `Decision needed: check the creator's email address and contact them directly, or drop this invitation.`,
  };
}

export const SUMMARY_SUBJECT = "Creator outreach summary";

export function summaryLine(inviteId: string, outcome: Outcome, acceptedFee: Paise | null): string {
  const fee = outcome === "CONFIRMED" && acceptedFee != null ? formatPlain(acceptedFee) : "-";
  return `${inviteId} | ${outcome} | ${fee}`;
}

export function renderSummary(lines: { inviteId: string; outcome: Outcome; acceptedFee: Paise | null }[]): Rendered {
  return { subject: SUMMARY_SUBJECT, body: lines.map((l) => summaryLine(l.inviteId, l.outcome, l.acceptedFee)).join("\n") };
}

export function renderValidationNotice(fileName: string, issues: { text: string; correction: string }[], appUrl: string | null): Rendered {
  const list = issues.map((i) => `- ${i.text}\n  Fix: ${i.correction}`).join("\n");
  return {
    subject: `Roster upload needs corrections: ${fileName}`,
    body:
      `The roster "${fileName}" was not accepted, and no creator has been contacted.\n\n` +
      `Please correct the following and upload the file again${appUrl ? ` at ${appUrl}` : ""}:\n\n` +
      list,
  };
}
