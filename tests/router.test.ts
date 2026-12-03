import { describe, expect, it } from "vitest";
import { applyRules, conditionMatches } from "@/src/router/rules";
import { finalise } from "@/src/router/policy";
import type { Item, Rule } from "@/src/types/item";

function item(partial: Partial<Item> = {}): Item {
  return {
    id: "item_1", title: "Hello", source: "Slack", kind: "slack_dm", externalId: "Slack:C1:1", status: "new", ownerAgent: "router", autonomy: "L1",
    created: new Date().toISOString(), reminderCount: 0, relatedIds: [], context: { from: "alice@acme.com", fromId: "U1", body: "can you approve the budget?", meta: { channel: "C1" } },
    ...partial,
  };
}
const rule = (name: string, condition: Rule["condition"], effect: Rule["effect"], status: Rule["status"] = "Active"): Rule => ({ id: name, name, condition, effect, status, created: "" });

describe("rule matching", () => {
  it("matches substrings case-insensitively and regexes", () => {
    expect(conditionMatches({ from: "ALICE" }, item())).toBe(true);
    expect(conditionMatches({ from: "/^U1$/" }, item())).toBe(true);
    expect(conditionMatches({ bodyContains: ["budget", "invoice"] }, item())).toBe(true);
    expect(conditionMatches({ source: "Gmail" }, item())).toBe(false);
    expect(conditionMatches({ channel: "C1", kind: ["slack_dm", "slack_mention"] }, item())).toBe(true);
  });
  it("applies only Active rules, later overriding earlier, deltas accumulating", () => {
    const rules = [
      rule("ignore alice", { from: "alice" }, { ignore: true }, "Proposed"),
      rule("budget is decision", { bodyContains: "budget" }, { category: "decision", urgency: 3 }),
      rule("alice is exec", { from: "alice" }, { urgencyDelta: 2 }),
    ];
    const d = applyRules(item(), rules);
    expect(d.ignore).toBeUndefined();
    expect(d.category).toBe("decision");
    expect(d.urgency).toBe(5);
    expect(d.urgencyConfirmed).toBe(true);
    expect(d.reasons).toEqual(["rule:budget is decision", "rule:alice is exec"]);
  });
  it("ignore rule short-circuits to ignore category", () => {
    const d = applyRules(item(), [rule("ignore alice", { from: "alice" }, { ignore: true })]);
    expect(d.ignore).toBe(true);
    expect(finalise(item(), d).category).toBe("ignore");
  });
});

describe("policy clamps", () => {
  it("downgrades LLM urgency 5 to 4 unless confirmed", () => {
    const d = finalise(item(), { category: "reply_needed", urgency: 5, reasons: [], urgencyConfirmed: false });
    expect(d.urgency).toBe(4);
    expect(d.reasons).toContain("policy:urgency5-needs-confirmation");
  });
  it("keeps urgency 5 when a rule confirmed it or a meeting is within 60 min", () => {
    expect(finalise(item(), { category: "reply_needed", urgency: 5, reasons: [], urgencyConfirmed: true }).urgency).toBe(5);
    const soon = item({ kind: "calendar_invite", context: { meta: { minutesToStart: 30 } } });
    expect(finalise(soon, { category: "decision", urgency: 5, reasons: [], urgencyConfirmed: false }).urgency).toBe(5);
  });
  it("never allows L2 for outbound categories", () => {
    const d = finalise(item(), { category: "reply_needed", urgency: 3, autonomy: "L2", reasons: [], urgencyConfirmed: false });
    expect(d.autonomy).toBe("L1");
    expect(d.ownerAgent).toBe("drafter");
  });
  it("allows L2 for internal categories and picks sensible owners", () => {
    expect(finalise(item(), { category: "agent_waiting", urgency: 3, autonomy: "L2", reasons: [], urgencyConfirmed: false }).autonomy).toBe("L2");
    expect(finalise(item({ kind: "calendar_invite" }), { category: "decision", reasons: [], urgencyConfirmed: false }).ownerAgent).toBe("scheduler");
    expect(finalise(item(), { category: "waiting_on_others", reasons: [], urgencyConfirmed: false }).ownerAgent).toBe("chaser");
    expect(finalise(item(), { category: "fyi", reasons: [], urgencyConfirmed: false }).autonomy).toBe("L0");
  });
});
