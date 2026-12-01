import { formatInr, formatPlain, type Paise } from "../money";
import { DEFAULT_STYLE, fillPlaceholders, type CreatorEmailKind, type StyleSettings } from "./style";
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

/** Brand identity plus the editable house style from the Writing studio (see ./style.ts). */
export interface Signature {
  brandName: string;
  signOff: string;
  style?: StyleSettings;
}

export const DEFAULT_SIGNATURE: Signature = { brandName: "Glowleaf", signOff: "Glowleaf Partnerships" };

function vars(b: Brief, sig: Signature) {
  return { firstName: firstName(b.creatorName), campaign: b.campaign, brand: sig.brandName };
}

function greet(b: Brief, sig: Signature): string {
  return fillPlaceholders(sig.style?.greeting || DEFAULT_STYLE.greeting, vars(b, sig));
}

/** One low-friction next step: the reply that closes the deal. */
function nudge(b: Brief, sig: Signature): string {
  return fillPlaceholders(sig.style?.closingNudge || DEFAULT_STYLE.closingNudge, vars(b, sig));
}

/** The manager's extra line for this kind of email, as its own paragraph before the sign-off. */
function note(b: Brief, sig: Signature, kind: CreatorEmailKind): string {
  const t = sig.style?.notes?.[kind];
  return t ? `${fillPlaceholders(t, vars(b, sig))}\n\n` : "";
}

/** Sign-off and the opt-out line. The opt-out is always present and is not editable. */
function footer(b: Brief, sig: Signature, kind: CreatorEmailKind): string {
  const valediction = sig.style?.valediction || DEFAULT_STYLE.valediction;
  const name = sig.style?.signOff || sig.signOff;
  return `${note(b, sig, kind)}${fillPlaceholders(valediction, vars(b, sig))}\n${fillPlaceholders(name, vars(b, sig))}\n\nP.S. If this one isn't for you, just reply "stop" and we won't email you again.`;
}

/** "Skincare" → "Your skincare content is a natural fit for this campaign…". Only from the roster's niche cell. */
function fitLine(b: Brief): string {
  const niche = b.niche?.trim();
  if (!niche) return "";
  return ` Your ${niche.toLowerCase()} content is a natural fit for this campaign, and we'd be excited to have you on board.`;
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
      `${greet(b, sig)}\n\n` +
      `${sig.brandName} would love to work with you on ${b.campaign}. The fee is ${formatInr(fee)} for ${b.deliverables}, to be posted by ${formatDeadline(b.postDeadline)}.` +
      fitLine(b) +
      extras(b) +
      `\n\n${confirmQuestion(fee)} ${nudge(b, sig)}\n\n` +
      footer(b, sig, "OPENING"),
  };
}

export function renderReminder(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}\n\n` +
      `Just following up on ${sig.brandName}'s invitation for ${b.campaign}, in case it got buried in your inbox: ${packageLine(b, fee)}.\n\n` +
      `We'd really love to have you involved. ${confirmQuestion(fee)} ${nudge(b, sig)}\n\n` +
      footer(b, sig, "REMINDER"),
  };
}

/** The creator named a fee within the approved limit: say yes warmly and make confirming effortless. */
export function renderOffer(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}\n\n` +
      `Thanks for getting back to us, and for being clear about what works for you. Good news: ${sig.brandName} can offer ${packageLine(b, fee)}.\n\n` +
      `${confirmQuestion(fee)} ${nudge(b, sig)}\n\n` +
      footer(b, sig, "OFFER"),
  };
}

/**
 * An intermediate counter-offer on the way to the maximum: thanks the creator for their figure,
 * raises the fee honestly (never claims it is the final budget) and keeps the yes easy.
 */
export function renderStepOffer(b: Brief, fee: Paise, step: 1 | 2, sig = DEFAULT_SIGNATURE, askedPaise?: Paise | null): Rendered {
  const ack =
    step === 2
      ? `Thank you for coming back to us, and for your patience while we work this out together.`
      : askedPaise != null
        ? `Thank you for sharing your rate of ${formatInr(askedPaise)}, and for being so open with us. We really value the care you put into your work.`
        : `Thank you for letting us know, and for being so open with us. We really value the care you put into your work.`;
  const move =
    step === 1
      ? `We've gone back to our budget and we'd like to meet you part of the way: ${sig.brandName} can raise the fee to ${packageLine(b, fee)}.`
      : `We've taken another careful look and we'd like to stretch further for you: ${sig.brandName} can now offer ${packageLine(b, fee)}.`;
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}

` +
      `${ack} ${move}

` +
      `We'd genuinely love to have you on ${b.campaign}. ${confirmQuestion(fee)} ${nudge(b, sig)}

` +
      footer(b, sig, "STEP_OFFER"),
  };
}

/**
 * The single offer at the approved maximum. Close gap: warm "we're nearly there";
 * after step offers: "we've stretched as far as we can"; otherwise respectful and direct.
 * Always says truthfully that this is the full approved budget.
 */
export function renderCounterMax(
  b: Brief,
  max: Paise,
  sig = DEFAULT_SIGNATURE,
  askedPaise?: Paise | null,
  gap: "CLOSE" | "DIRECT" | "AFTER_STEPS" = askedPaise != null && askedPaise <= Math.round(max * 1.15) ? "CLOSE" : "DIRECT",
): Rendered {
  const rate = askedPaise != null ? ` of ${formatInr(askedPaise)}` : "";
  const lead =
    gap === "CLOSE"
      ? `Thank you so much for sharing your rate${rate}. We're really close, and we'd love to make this work with you, so we've gone to the very top of our budget: ${sig.brandName} can offer ${packageLine(b, max)}.`
      : gap === "AFTER_STEPS"
        ? `Thank you for your patience while we worked on this${askedPaise != null ? `, and for sharing your rate${rate}` : ""}. We've stretched as far as we possibly can: ${sig.brandName} can offer ${packageLine(b, max)}.`
        : `Thank you for sharing your rate${rate}. We understand and respect the value you bring to every collaboration. The most ${sig.brandName} can offer for this campaign is ${packageLine(b, max)}.`;
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}

` +
      `${lead} That is the full budget approved for this collaboration, so it is our best offer.

` +
      `We'd genuinely love to have you on ${b.campaign}. ${confirmQuestion(max)} ${nudge(b, sig)}

` +
      footer(b, sig, "COUNTER_MAX"),
  };
}

export function renderPoliteDecline(b: Brief, max: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}\n\n` +
      `Thank you for being so open with us about your rate. ${formatInr(max)} is the full budget we have for ${b.campaign}, so we won't be able to go ahead together this time.\n\n` +
      `We really appreciated the conversation and would be glad to work with you on a future ${sig.brandName} campaign.\n\n` +
      footer(b, sig, "POLITE_DECLINE"),
  };
}

export function renderClarify(b: Brief, fee: Paise, reason: string, sig = DEFAULT_SIGNATURE): Rendered {
  const lead = /single total fee|more than one fee/.test(reason)
    ? "So we can get this right, we need one total fee for the whole package."
    : /deliverables or deadline/.test(reason)
      ? "This campaign is briefed as a set package, so we want to be sure we've understood you."
      : "We want to be sure we've understood you correctly.";
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}\n\n` +
      `Thanks so much for your reply. ${lead}\n\n` +
      `Will you take on ${b.deliverables}, to be posted by ${formatDeadline(b.postDeadline)}, for ${formatInr(fee)} in total? A quick "yes" or "no" is perfect.\n\n` +
      footer(b, sig, "CLARIFY"),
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
      `${greet(b, sig)}\n\n` +
      `Great question. ${answer}\n\n` +
      `To recap: ${packageLine(b, fee)}. ${confirmQuestion(fee)} ${nudge(b, sig)}\n\n` +
      footer(b, sig, "ANSWER"),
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
      `${greet(b, sig)}\n\n` +
      `Thanks for asking.\n${lines.join("\n")}\n\n` +
      `On those terms: ${packageLine(b, fee)}. ${confirmQuestion(fee)} ${nudge(b, sig)}\n\n` +
      footer(b, sig, "ANSWER"),
  };
}

export function renderAgreement(b: Brief, fee: Paise, sig = DEFAULT_SIGNATURE): Rendered {
  return {
    subject: creatorSubject(b),
    body:
      `${greet(b, sig)}\n\n` +
      `Wonderful, thank you, that's confirmed: ${packageLine(b, fee)}.\n\n` +
      `We're excited to have you on ${b.campaign}. The ${sig.brandName} team will be in touch about next steps.\n\n` +
      footer(b, sig, "AGREEMENT"),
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
  /** Link to the manager's view of this run, where the creator and the whole conversation are shown. */
  reviewUrl?: string | null;
}

function reviewLine(url: string | null | undefined): string {
  return url ? `Review this creator and the full conversation: ${url}\n\n` : "";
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
      reviewLine(e.reviewUrl) +
      `Decision needed: whether ${"Glowleaf"} grants ${topics} for this collaboration, and on what terms. Please reply to the creator directly at ${e.creatorEmail}.`,
  };
}

export function renderDeliveryEscalation(b: Brief, creatorId: string, creatorEmail: string, problem: string, reviewUrl?: string | null): Rendered {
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
      reviewLine(reviewUrl) +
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
