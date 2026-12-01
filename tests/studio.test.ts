import { afterEach, describe, expect, it } from "vitest";
import { renderCounterMax, renderOpening } from "@/server/engine/render";
import { normaliseStyle } from "@/server/engine/style";
import type { Brief } from "@/server/engine/types";
import { addFeedback, assembleUpload, listFeedback, listRuns, listSentEmails, saveStyle, storeUploadPart } from "@/server/service/studio";
import { buildRoster } from "@/server/workbook/build";
import { harness, reply, upload, type Harness } from "./helpers";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const R = (n: number) => n * 100;
const brief: Brief = {
  inviteId: "INV-001",
  creatorName: "Riya Kapoor",
  niche: null,
  campaign: "Glow Serum Launch",
  deliverables: "1 Reel and 2 Stories",
  postDeadline: "2026-12-15",
  product: null,
  brief: null,
  exclusivityTerms: null,
  usageTerms: null,
};
const riya = { id: "C001", name: "Riya Kapoor", email: "riya@creators.test", standard: 10000, max: 14000 };

describe("writing studio: style rules", () => {
  it("custom wording changes greeting, closing, sign-off and per-email notes, never the commercial terms", () => {
    const style = { greeting: "Hello {first_name}!", closingNudge: "Just hit reply with a yes.", valediction: "Cheers,", signOff: "Team {brand}", notes: { OPENING: "We loved your recent {campaign} ideas." } };
    const body = renderOpening(brief, R(10000), { brandName: "Glowleaf", signOff: "Glowleaf Partnerships", style }).body;
    expect(body.startsWith("Hello Riya!\n\n")).toBe(true);
    expect(body).toContain("The fee is ₹10,000 for 1 Reel and 2 Stories, to be posted by 15 December 2026.");
    expect(body).toContain("Can you confirm that you're happy to take this on for ₹10,000? Just hit reply with a yes.");
    expect(body).toContain("We loved your recent Glow Serum Launch ideas.\n\nCheers,\nTeam Glowleaf");
    expect(body).toContain('P.S. If this one isn\'t for you, just reply "stop" and we won\'t email you again.');
    // A note for another email type does not leak into this one.
    const counter = renderCounterMax(brief, R(14000), { brandName: "Glowleaf", signOff: "x", style }, R(15000), "CLOSE").body;
    expect(counter).not.toContain("We loved your recent");
  });

  it("rejects numbers, money, links, unknown placeholders and a greeting without the name", () => {
    const r = normaliseStyle({
      greeting: "Hi there,",
      closingNudge: "Reply by 5 pm for ₹500 extra",
      valediction: "See www.glowleaf.in",
      signOff: "{manager}",
      notes: { OPENING: "x".repeat(401), NOT_A_KIND: "ignored" },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const text = r.issues.map((i) => `${i.field}: ${i.message}`).join("\n");
    expect(text).toContain("greeting: Greeting must include {first_name}");
    expect(text).toContain("closingNudge: Closing line contains a number");
    expect(text).toContain("closingNudge: Closing line mentions money");
    expect(text).toContain("valediction: Sign-off contains a link or email address");
    expect(text).toContain("signOff: Signature name uses {manager}");
    expect(text).toContain("notes.OPENING: Note for the invitation email is 401 characters");
    expect(normaliseStyle({ greeting: "  Hey   {first_name},  " })).toEqual({ ok: true, settings: { greeting: "Hey {first_name}," } });
  });
});

describe("writing studio: feedback loop end to end", () => {
  it("feedback on a sent email → new style version → the next emails use it and record the version", async () => {
    h = await harness();
    const r1 = await upload(h, await buildRoster([riya], [{ invite: "INV-001", creator: "C001" }]), { key: "run-one-aaaaaaaaaaaaaaa" });
    if (r1.kind !== "created") throw new Error(r1.kind);

    const sent = await listSentEmails(h.ctx);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "OPENING", inviteId: "INV-001", status: "SENT", styleVersion: 0, feedbackCount: 0 });

    const fb = await addFeedback(h.ctx, { messageId: sent[0].id, feedback: "Sign off as Team Glowleaf and sound less formal." });
    expect(fb.ok).toBe(true);
    expect(await addFeedback(h.ctx, { feedback: "x" })).toEqual({ ok: false, error: "Write what should change next time." });
    expect((await listFeedback(h.ctx))[0]).toMatchObject({ status: "OPEN", emailKind: "OPENING", inviteId: "INV-001" });

    const bad = await saveStyle(h.ctx, { settings: { closingNudge: "Pay ₹20,000" } });
    expect(bad.ok).toBe(false);

    const saved = await saveStyle(h.ctx, { settings: { valediction: "Cheers,", signOff: "Team {brand}" }, note: "Less formal", feedbackIds: [fb.ok ? fb.id : 0] });
    expect(saved).toEqual({ ok: true, version: 1 });
    expect((await listFeedback(h.ctx))[0]).toMatchObject({ status: "APPLIED", appliedIn: 1 });

    // The negotiation reply in the existing run is written with the new style.
    await reply(h, r1.accessToken, "INV-001", "Could you do ₹12,000?");
    const offer = h.mail.to("riya@creators.test")[1];
    expect(offer.text).toContain("Cheers,\nTeam Glowleaf");
    expect(offer.text).toContain("Glowleaf can offer ₹12,000");

    // A new campaign's opening uses it too, and records version 1.
    const r2 = await upload(h, await buildRoster([{ ...riya, email: "riya2@creators.test" }], [{ invite: "INV-009", creator: "C001" }]), { key: "run-two-bbbbbbbbbbbbbbb" });
    if (r2.kind !== "created") throw new Error(r2.kind);
    expect(h.mail.to("riya2@creators.test")[0].text).toContain("Cheers,\nTeam Glowleaf");
    const after = await listSentEmails(h.ctx);
    expect(after.map((e) => [e.inviteId, e.kind, e.styleVersion])).toEqual([
      ["INV-009", "OPENING", 1],
      ["INV-001", "OFFER", 1],
      ["INV-001", "OPENING", 0],
    ]);

    const runs = await listRuns(h.ctx);
    expect(runs).toHaveLength(2);
    expect(runs.find((x) => x.token === r1.accessToken)).toMatchObject({ invitations: 1, open: 1, emailsSent: 2, status: "ACTIVE" });
  });

  it("joins a large upload sent in parts, in order, and refuses an incomplete one", async () => {
    h = await harness();
    await storeUploadPart(h.ctx, "key-aaaaaaaaaaaaaaaa", 1, 2, Buffer.from("world"));
    expect(await assembleUpload(h.ctx, "key-aaaaaaaaaaaaaaaa")).toEqual({ ok: false, error: "Part of the file is missing. Press Upload again." });
    await storeUploadPart(h.ctx, "key-aaaaaaaaaaaaaaaa", 0, 2, Buffer.from("hello "));
    const r = await assembleUpload(h.ctx, "key-aaaaaaaaaaaaaaaa");
    expect(r.ok && r.buffer.toString()).toBe("hello world");
    // Parts are removed once joined.
    expect(await assembleUpload(h.ctx, "key-aaaaaaaaaaaaaaaa")).toEqual({ ok: false, error: "The upload did not arrive. Press Upload again." });
  });
});
