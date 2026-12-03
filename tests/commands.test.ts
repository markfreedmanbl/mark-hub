import { describe, expect, it } from "vitest";
import { parseGrammar, runCommandText, validateCommand } from "@/src/commands";
import { getStore } from "@/src/notion/store";
import { setSystemValue } from "@/src/notion/runlog";
import type { Item } from "@/src/types/item";
import { fakeExecutors } from "./fakes";

describe("command grammar", () => {
  it("parses the spec example", () => {
    expect(parseGrammar("approve 2, reject 4, snooze 5 till 3pm, draft reply to 1 saying no")).toEqual([
      { verb: "approve", ref: { kind: "number", n: 2 } },
      { verb: "reject", ref: { kind: "number", n: 4 }, note: undefined },
      { verb: "snooze", ref: { kind: "number", n: 5 }, until: "3pm" },
      { verb: "draft", ref: { kind: "number", n: 1 }, instruction: "no" },
    ]);
  });
  it("parses multi refs, notes, snooze tomorrow, done, list, help", () => {
    expect(parseGrammar("approve 1 and 3")).toEqual([
      { verb: "approve", ref: { kind: "number", n: 1 } },
      { verb: "approve", ref: { kind: "number", n: 3 } },
    ]);
    expect(parseGrammar("reject 2 (too long)")).toEqual([{ verb: "reject", ref: { kind: "number", n: 2 }, note: "too long" }]);
    expect(parseGrammar("snooze 4 tomorrow")).toEqual([{ verb: "snooze", ref: { kind: "number", n: 4 }, until: "tomorrow" }]);
    expect(parseGrammar("done 6; list drafts; help")).toEqual([{ verb: "done", ref: { kind: "number", n: 6 } }, { verb: "list", view: "drafts" }, { verb: "help" }]);
  });
  it("returns undefined for conversational text so the LLM takes over", () => {
    expect(parseGrammar("hmm what do you think about the budget thing")).toBeUndefined();
  });
});

describe("command execution and validation", () => {
  async function seed(n: number, p: Partial<Item> = {}): Promise<Item[]> {
    const items: Item[] = [];
    for (let i = 1; i <= n; i++) {
      items.push(await getStore().items.create({ title: `item ${i}`, source: "Slack", kind: "slack_dm", externalId: `Slack:C:${i}`, status: "awaiting_mark", ownerAgent: "drafter", autonomy: "L1", draft: `draft ${i}`, proposedAction: { kind: "slack_reply", channel: "C", text: `draft ${i}` }, category: "reply_needed", urgency: 3, ...p }));
    }
    await setSystemValue("digest.lastOrder", items.map((i) => i.id).join(","));
    return items;
  }
  it("resolves digest numbers and runs approve/reject/snooze", async () => {
    const items = await seed(3);
    const { results } = await runCommandText("approve 1, reject 2, snooze 3 till 3pm", { via: "slack_text", now: new Date("2026-12-03T15:00:00Z") });
    expect(results.map((r) => r.ok)).toEqual([true, true, true]);
    expect(fakeExecutors.slack).toEqual([{ channel: "C", text: "draft 1", threadTs: undefined }]);
    const store = getStore();
    expect((await store.items.get(items[0]!.id))?.status).toBe("done");
    expect((await store.items.get(items[1]!.id))?.status).toBe("rejected");
    expect((await store.items.get(items[2]!.id))?.status).toBe("snoozed");
  });
  it("voice approvals of external actions require a confirm step", async () => {
    await seed(1);
    const first = await runCommandText("approve 1", { via: "voice" });
    expect(first.results[0]?.needsConfirm).toBe(true);
    expect(fakeExecutors.slack).toHaveLength(0);
    const second = await runCommandText("approve 1", { via: "voice", confirmed: true });
    expect(second.results[0]?.ok).toBe(true);
    expect(fakeExecutors.slack).toHaveLength(1);
  });
  it("rejects commands whose action is outside the worker's allowed list", async () => {
    const [item] = await seed(1, { ownerAgent: "reminder" });
    expect(validateCommand({ verb: "approve", ref: { kind: "id", id: item!.id } }, item)).toMatch(/not allowed/);
    expect(validateCommand({ verb: "approve", ref: { kind: "number", n: 9 } }, undefined)).toBe("No such item.");
  });
  it("draft command rewrites the draft and keeps the item awaiting approval", async () => {
    const [item] = await seed(1);
    const { results } = await runCommandText("draft reply to 1 saying no thanks", { via: "hub" });
    expect(results[0]?.ok).toBe(true);
    const after = await getStore().items.get(item!.id);
    expect(after?.draft).toBe("Thanks, I will come back to you tomorrow.");
    expect(after?.status).toBe("awaiting_mark");
    expect(fakeExecutors.slack).toHaveLength(0);
  });
});
