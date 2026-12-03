import { describe, expect, it } from "vitest";
import { decide, digestSection } from "@/src/escalator/decide";
import { buildDigestSections } from "@/src/escalator/digest";
import { reminderDue } from "@/src/workers/reminder";
import type { Item } from "@/src/types/item";

const base = (p: Partial<Item> = {}): Item => ({
  id: "i", title: "t", source: "Slack", kind: "slack_dm", externalId: "x", status: "awaiting_mark", ownerAgent: "drafter", autonomy: "L1",
  created: "2026-12-03T14:00:00Z", reminderCount: 0, relatedIds: [], category: "reply_needed", urgency: 3, ...p,
});

describe("escalation thresholds", () => {
  const inWindow = { insideWindow: true, pingsLastHour: 0 };
  it("urgency 5 → realtime inside the window", () => {
    expect(decide(base({ urgency: 5 }), inWindow).channel).toBe("realtime");
  });
  it("urgency 5 outside the window → queued for digest", () => {
    expect(decide(base({ urgency: 5 }), { insideWindow: false, pingsLastHour: 0 }).channel).toBe("digest");
  });
  it("urgency 5 over the hourly ping budget → digest", () => {
    expect(decide(base({ urgency: 5 }), { insideWindow: true, pingsLastHour: 3 }).channel).toBe("digest");
    expect(decide(base({ urgency: 5 }), { insideWindow: true, pingsLastHour: 2 }).channel).toBe("realtime");
  });
  it("urgency 3–4 → digest; 1–2 and fyi → hub only", () => {
    expect(decide(base({ urgency: 4 }), inWindow).channel).toBe("digest");
    expect(decide(base({ urgency: 3 }), inWindow).channel).toBe("digest");
    expect(decide(base({ urgency: 2 }), inWindow).channel).toBe("hub_only");
    expect(decide(base({ urgency: 5, category: "fyi" }), inWindow).channel).toBe("hub_only");
  });
  it("items not awaiting Mark are never escalated", () => {
    expect(decide(base({ status: "routed", urgency: 5 }), inWindow).channel).toBe("none");
    expect(decide(base({ status: "done", urgency: 5 }), inWindow).channel).toBe("none");
  });
});

describe("digest composition", () => {
  it("splits into decisions / agents / drafts and counts hub-only", () => {
    const items = [
      base({ id: "a", category: "decision", urgency: 4 }),
      base({ id: "b", category: "agent_waiting", kind: "claude_session", urgency: 3 }),
      base({ id: "c", category: "reply_needed", draft: "hi", urgency: 3 }),
      base({ id: "d", category: "fyi", urgency: 2 }),
      base({ id: "e", category: "reply_needed", urgency: 2 }),
      base({ id: "f", status: "done", urgency: 5 }),
    ];
    const s = buildDigestSections(items);
    expect(s.decisions.map((i) => i.id)).toEqual(["a"]);
    expect(s.waitingAgents.map((i) => i.id)).toEqual(["b"]);
    expect(s.drafts.map((i) => i.id)).toEqual(["c"]);
    expect(s.hubOnlyCount).toBe(2);
    expect(digestSection(base({ status: "snoozed" }))).toBeUndefined();
  });
});

describe("reminder schedule", () => {
  const claude = base({ kind: "claude_session", category: "agent_waiting", ownerAgent: "reminder" });
  it("claude: 30 min, then 2 h, then digest only", () => {
    expect(reminderDue(claude, new Date("2026-12-03T14:29:00Z")).due).toBe(false);
    expect(reminderDue(claude, new Date("2026-12-03T14:31:00Z")).due).toBe(true);
    const afterFirst = { ...claude, reminderCount: 1, lastReminded: "2026-12-03T14:31:00Z" };
    expect(reminderDue(afterFirst, new Date("2026-12-03T15:00:00Z")).due).toBe(false);
    expect(reminderDue(afterFirst, new Date("2026-12-03T16:01:00Z")).due).toBe(true);
    const afterSecond = { ...afterFirst, reminderCount: 2, lastReminded: "2026-12-03T16:01:00Z" };
    expect(reminderDue(afterSecond, new Date("2026-12-04T10:00:00Z")).due).toBe(false);
  });
  it("popper: 15 min for input_required, 60 min for completed", () => {
    const input = base({ kind: "popper_run", category: "agent_waiting", context: { meta: { popperStatus: "input_required" } } });
    expect(reminderDue(input, new Date("2026-12-03T14:16:00Z")).due).toBe(true);
    const done = base({ kind: "popper_run", category: "agent_waiting", context: { meta: { popperStatus: "completed" } } });
    expect(reminderDue(done, new Date("2026-12-03T14:30:00Z")).due).toBe(false);
    expect(reminderDue(done, new Date("2026-12-03T15:01:00Z")).due).toBe(true);
  });
});
