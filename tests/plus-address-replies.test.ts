import { afterEach, describe, expect, it } from "vitest";
import { sameMailbox } from "@/server/service/inbound";
import { buildRoster } from "@/server/workbook/build";
import { harness, reply, state, type Harness } from "./helpers";

/**
 * Live test 11 Dec 2026: the roster used plus addresses of the connected Gmail
 * (owner+c4@…). Gmail sends the owner's reply from the base address (owner@…), so the
 * "yes" in INV-004's own thread was rejected as "not the creator on this thread".
 */
describe("sameMailbox", () => {
  it("treats a +tag and letter case as the same mailbox", () => {
    expect(sameMailbox("owner@school.test", "Owner+c4@School.test")).toBe(true);
    expect(sameMailbox("owner+c1@school.test", "owner+c4@school.test")).toBe(true);
  });
  it("keeps different people and different domains apart", () => {
    expect(sameMailbox("other@school.test", "owner+c4@school.test")).toBe(false);
    expect(sameMailbox("owner@other.test", "owner+c4@school.test")).toBe(false);
  });
});

describe("replies from the base address of a plus-addressed creator", () => {
  let h: Harness;
  afterEach(async () => h?.close());

  async function setup() {
    h = await harness();
    const wb = await buildRoster(
      [
        { id: "C1", name: "Sagar", email: "owner+c1@school.test", standard: 10000, max: 14000 },
        { id: "C2", name: "Sagar", email: "owner+c2@school.test", standard: 10000, max: 14000 },
      ],
      [
        { invite: "INV-001", creator: "C1" },
        { invite: "INV-002", creator: "C2" },
      ],
    );
    const { upload } = await import("./helpers");
    const res = await upload(h, wb);
    if (res.kind !== "created") throw new Error(res.kind);
    return res.accessToken;
  }

  it("a 'yes' sent from owner@ in INV-001's conversation confirms INV-001 only", async () => {
    const token = await setup();
    await reply(h, token, "INV-001", "yes", { from: "owner@school.test", to: "" });
    expect((await state(h, token, "INV-001")).state).toBe("CONFIRMED");
    expect((await state(h, token, "INV-002")).state).toBe("AWAITING_FIRST_REPLY");
  });

  it("a stranger writing in the same conversation is still ignored", async () => {
    const token = await setup();
    await reply(h, token, "INV-001", "yes", { from: "stranger@school.test", to: "" });
    expect((await state(h, token, "INV-001")).state).toBe("AWAITING_FIRST_REPLY");
  });
});
