import type { ReceivedEmail } from "../mail/transport";
import type { Ctx } from "./context";
import { receiveInbound, type InboundResult } from "./inbound";
import { mapInvitation, newId, replyAddress } from "./store";

/**
 * Test-mode helpers: deliver a simulated creator email through exactly the
 * same inbound path a provider webhook uses. Never reachable in production
 * (the routes refuse unless TEST_CONTROLS=1 outside Vercel production).
 */
export interface SimulatedReply {
  runToken: string;
  inviteId: string;
  text: string;
  from?: string;
  subject?: string;
  headers?: Record<string, string>;
  html?: string | null;
  /** Default: the invitation's reply address. Set to "" to omit it (forces fallback matching). */
  to?: string;
  providerEmailId?: string;
}

export async function injectReply(ctx: Ctx, r: SimulatedReply): Promise<InboundResult & { providerEmailId: string }> {
  const row = (
    await ctx.db.query(
      "select i.* from invitations i join runs r on r.id = i.run_id where (r.access_token = $1 or r.id::text = $1) and i.invite_id = $2",
      [r.runToken, r.inviteId],
    )
  ).rows[0];
  if (!row) throw new Error(`no invitation ${r.inviteId} in that run`);
  const inv = mapInvitation(row);
  const providerEmailId = r.providerEmailId ?? `sim-${newId()}`;
  const email: ReceivedEmail = {
    providerEmailId,
    from: (r.from ?? inv.creator_email).toLowerCase(),
    to: r.to === "" ? ["partnerships@glowleaf.test"] : [r.to ?? replyAddress(ctx, inv) ?? "partnerships@glowleaf.test"],
    subject: r.subject ?? `Re: [${inv.invite_id}] ${inv.campaign}`,
    text: r.text,
    html: r.html ?? null,
    headers: r.headers ?? {},
    messageId: `<${providerEmailId}@creator.test>`,
    inReplyTo: null,
    references: [],
    receivedAt: ctx.clock.now(),
  };
  const res = await receiveInbound(ctx, email);
  return { ...res, providerEmailId };
}
