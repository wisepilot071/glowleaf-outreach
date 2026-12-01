import type { Clock } from "../clock";
import type { Db } from "../db/types";
import type { Interpreter } from "../engine/types";
import type { Signature } from "../engine/render";
import type { MailTransport } from "../mail/transport";

export interface AppConfig {
  /** From header for every email, e.g. "Glowleaf Partnerships <partnerships@glowleaf.in>". */
  mailFrom: string;
  /** Domain that receives creator replies; replies go to reply+<token>@<inboundDomain>. */
  inboundDomain: string;
  reminderAfterMin: number;
  cutoffAfterMin: number;
  reportDeadlineMin: number;
  signature: Signature;
  appBaseUrl: string | null;
  /** When set, mail to any other address fails permanently (protects live tests). */
  allowedRecipients: string[] | null;
  maxCreatorEmailsPerInvitation: number;
  duplicateWindowMin: number;
  maxSendAttempts: number;
  /** Automatic inbox check interval for polled mailboxes (Gmail). Reminders/cutoffs always check first. */
  mailboxPollIntervalMin: number;
}

export interface Ctx {
  db: Db;
  clock: Clock;
  transport: MailTransport;
  interpreter: Interpreter;
  config: AppConfig;
}

export const DEFAULT_CONFIG: AppConfig = {
  mailFrom: "Glowleaf Partnerships <partnerships@glowleaf.test>",
  inboundDomain: "inbound.glowleaf.test",
  reminderAfterMin: 45,
  cutoffAfterMin: 105,
  reportDeadlineMin: 120,
  signature: { brandName: "Glowleaf", signOff: "Glowleaf Partnerships" },
  appBaseUrl: null,
  allowedRecipients: null,
  maxCreatorEmailsPerInvitation: 8,
  duplicateWindowMin: 30,
  maxSendAttempts: 6,
  mailboxPollIntervalMin: 60,
};
