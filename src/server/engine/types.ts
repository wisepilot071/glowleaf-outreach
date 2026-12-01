import type { Paise } from "../money";

export const OPEN_STATES = [
  "QUEUED",
  "AWAITING_FIRST_REPLY",
  "AWAITING_OFFER_ACCEPTANCE",
  "AWAITING_COUNTER_RESPONSE",
  "AWAITING_CLARIFICATION",
] as const;
export const OUTCOMES = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const;

export type OpenState = (typeof OPEN_STATES)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type InvitationState = OpenState | Outcome;

export function isTerminal(s: string): s is Outcome {
  return (OUTCOMES as readonly string[]).includes(s);
}

export interface Brief {
  inviteId: string;
  creatorName: string;
  /** Creator niche from the roster (used only to personalise wording). */
  niche?: string | null;
  campaign: string;
  deliverables: string;
  postDeadline: string;
  product: string | null;
  brief: string | null;
  exclusivityTerms: string | null;
  usageTerms: string | null;
}

/** Everything the decision rules may look at for one invitation. */
export interface NegotiationView {
  state: InvitationState;
  standardFeePaise: Paise;
  maxFeePaise: Paise;
  currentOfferPaise: Paise | null;
  counterUsed: boolean;
  /** Intermediate counter-offers already made (0–2) before the one maximum offer. */
  stepOffersUsed: number;
  clarificationUsed: boolean;
  creatorReplied: boolean;
  brief: Brief;
}

export type RightsTopic = "EXCLUSIVITY" | "AD_USAGE";

export type AmountRole =
  | "ASK" // a total fee the creator is asking for or committing to
  | "OFFER_REF" // refers to Glowleaf's current offer
  | "REJECTED_REF" // an amount the creator says does not work
  | "PRIOR" // their usual / previous rate
  | "OTHER_OFFER" // another brand's offer
  | "PER_UNIT" // per reel / per story rate
  | "DEPOSIT" // advance / deposit
  | "TAX_EXTRA" // amount plus GST / taxes
  | "RANGE"; // one end of a range

export interface AmountMention {
  paise: Paise;
  text: string;
  role: AmountRole;
  inQuestion: boolean;
  sentence: string;
}

export type FactualTopic = "DEADLINE" | "DELIVERABLES" | "FEE" | "CAMPAIGN" | "PRODUCT";

/** Structured reading of the newly authored part of one creator email. It authorizes nothing. */
export interface Observation {
  source: "rules" | "model";
  authoredText: string;
  autoReply: boolean;
  optOut: boolean;
  rights: { topic: RightsTopic; quote: string }[];
  decline: boolean;
  affirmative: boolean;
  interestOnly: boolean;
  commitment: boolean;
  conditional: boolean;
  hedged: boolean;
  negatesOffer: boolean;
  scopeChange: boolean;
  amounts: AmountMention[];
  factualQuestion: FactualTopic | null;
  unansweredQuestion: boolean;
  evidence: string;
  notes: string[];
}

export interface InterpretContext {
  currentOfferPaise: Paise | null;
  standardFeePaise: Paise;
  maxFeePaise: Paise;
}

export interface InboundContent {
  subject: string;
  text: string | null;
  html: string | null;
  headers: Record<string, string>;
}

export interface Interpreter {
  readonly name: string;
  interpret(input: InboundContent, ctx: InterpretContext): Promise<Observation>;
}

export type Decision =
  | { type: "OPT_OUT" }
  | { type: "IGNORE_AUTO_REPLY" }
  | { type: "IGNORE_EMPTY" }
  | { type: "ESCALATE"; topics: RightsTopic[]; quote: string; feeUnderDiscussionPaise: Paise | null }
  | { type: "DECLINE"; reason: string }
  | { type: "CONFIRM"; feePaise: Paise; evidence: string; basis: "ACCEPTED_OFFER" | "COMMITTED_AMOUNT" }
  | { type: "OFFER"; feePaise: Paise; reason: string }
  | { type: "STEP_OFFER"; feePaise: Paise; askedPaise: Paise | null; step: 1 | 2 }
  | { type: "COUNTER_MAX"; feePaise: Paise; askedPaise: Paise | null; gap: "CLOSE" | "DIRECT" | "AFTER_STEPS" }
  | { type: "POLITE_DECLINE"; askedPaise: Paise; reason: string }
  | { type: "CLARIFY"; reason: string }
  | { type: "DECLINE_UNCLEAR"; reason: string }
  | { type: "ANSWER"; topic: FactualTopic }
  | { type: "ANSWER_TERMS"; topics: RightsTopic[] };
