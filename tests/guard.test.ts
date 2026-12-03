import { describe, expect, it } from "vitest";
import { actionHash, assertAllowed, createApproval, GuardError } from "@/src/actions/guard";
import { executeAction } from "@/src/actions/execute";
import { approveItem } from "@/src/actions/approvals";
import { getStore } from "@/src/notion/store";
import type { Item, ProposedAction } from "@/src/types/item";
import { fakeExecutors } from "./fakes";

const reply: ProposedAction = { kind: "slack_reply", channel: "C1", text: "hello" };
const now = new Date("2026-12-03T15:00:00Z");

describe("hard-rule guard", () => {
  it("lets internal actions through without approval", () => {
    expect(() => assertAllowed("i1", { kind: "notion_task_create", title: "x" }, undefined)).not.toThrow();
    expect(() => assertAllowed("i1", { kind: "notify_mark", text: "x" }, undefined)).not.toThrow();
    expect(() => assertAllowed("i1", { kind: "none" }, undefined)).not.toThrow();
  });
  it("rejects every external action without an approval", () => {
    for (const a of [reply, { kind: "gmail_send_draft", draftId: "d" }, { kind: "calendar_respond", eventId: "e", response: "accepted" }, { kind: "slack_nudge", channel: "C", text: "x" }] as ProposedAction[]) {
      expect(() => assertAllowed("i1", a, undefined)).toThrowError(GuardError);
    }
  });
  it("accepts a matching, fresh approval from Mark", () => {
    const approval = createApproval("i1", reply, "slack_button", now);
    expect(() => assertAllowed("i1", reply, approval, { now })).not.toThrow();
  });
  it("rejects when the action changed after approval (edited draft)", () => {
    const approval = createApproval("i1", reply, "hub", now);
    expect(() => assertAllowed("i1", { ...reply, text: "hello!" }, approval, { now })).toThrowError(/does not match/);
  });
  it("rejects approvals for another item, expired, consumed or not from Mark", () => {
    const approval = createApproval("i1", reply, "voice", now);
    expect(() => assertAllowed("i2", reply, approval, { now })).toThrowError(/different item/);
    expect(() => assertAllowed("i1", reply, approval, { now: new Date(now.getTime() + 25 * 3600_000) })).toThrowError(/expired/);
    expect(() => assertAllowed("i1", reply, approval, { now, consumedHashes: new Set([actionHash("i1", reply)]) })).toThrowError(/already used/);
    expect(() => assertAllowed("i1", reply, { ...approval, by: "someone" as "mark" }, { now })).toThrowError(GuardError);
  });
  it("rejects actions the owner worker may not take", () => {
    expect(() => assertAllowed("i1", reply, createApproval("i1", reply, "hub", now), { now, allowedKinds: new Set(["gmail_send_draft"]) })).toThrowError(/not allowed/);
  });
});

describe("executeAction is the only path and enforces the guard", () => {
  async function seed(p: Partial<Item> = {}) {
    return getStore().items.create({ title: "t", source: "Slack", kind: "slack_dm", externalId: "Slack:C1:1", status: "awaiting_mark", ownerAgent: "drafter", autonomy: "L1", draft: "hello", proposedAction: reply, context: { meta: { channel: "C1" } }, ...p });
  }
  it("refuses an unapproved external action and performs nothing", async () => {
    const item = await seed();
    await expect(executeAction(item, reply, undefined, now)).rejects.toThrowError(GuardError);
    expect(fakeExecutors.slack).toHaveLength(0);
  });
  it("executes an approved action once; the same approval cannot be replayed", async () => {
    const item = await seed();
    const approval = createApproval(item.id, reply, "slack_button", now);
    await executeAction(item, reply, approval, now);
    expect(fakeExecutors.slack).toEqual([{ channel: "C1", text: "hello", threadTs: undefined }]);
    await expect(executeAction(item, reply, approval, now)).rejects.toThrowError(/already used/);
  });
  it("approveItem with an edited draft sends the edited text and records 'edited'", async () => {
    const item = await seed();
    const r = await approveItem(item.id, "hub", "hello there", now);
    expect(r.ok).toBe(true);
    expect(fakeExecutors.slack[0]?.text).toBe("hello there");
    const after = await getStore().items.get(item.id);
    expect(after?.status).toBe("done");
    expect(after?.decision).toBe("edited");
  });
  it("approveItem unchanged records 'approved_unchanged'", async () => {
    const item = await seed();
    await approveItem(item.id, "slack_text", undefined, now);
    expect((await getStore().items.get(item.id))?.decision).toBe("approved_unchanged");
  });
  it("a worker that is not allowed the action is blocked at approval time", async () => {
    const item = await seed({ ownerAgent: "reminder", proposedAction: reply });
    const r = await approveItem(item.id, "hub", undefined, now);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Blocked by guard/);
    expect(fakeExecutors.slack).toHaveLength(0);
    expect((await getStore().items.get(item.id))?.status).toBe("awaiting_mark");
  });
});
