import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { withRunLog } from "@/src/notion/runlog";
import type { Item, Status } from "@/src/types/item";
import { classifyWithLlm, summariseWithLlm } from "./llm";
import { finalise } from "./policy";
import { applyRules, builtinDecision } from "./rules";
import type { RoutingDecision } from "./types";

export type { RoutingDecision } from "./types";

/**
 * Route one item: rules first, LLM second, policy last. Idempotent: only
 * `new` items are routed; anything else is returned unchanged.
 */
export async function routeItem(itemId: string): Promise<Item | undefined> {
  const store = getStore();
  const item = await store.items.get(itemId);
  if (!item) return undefined;
  if (item.status !== "new") return item;

  return withRunLog("router", itemId, async () => {
    const rules = await store.rules.listActive().catch(() => []);
    let partial = applyRules(item, rules, builtinDecision(item));
    let tokens = 0;
    let llmSummary: string | undefined;

    const needsLlm = !partial.ignore && (!partial.category || !partial.urgency || (!partial.summary && !item.summary));
    if (needsLlm) {
      try {
        const { result, tokens: t1 } = await classifyWithLlm(item);
        tokens += t1;
        partial = {
          ...partial,
          category: partial.category ?? result.category,
          urgency: partial.urgency ?? (result.urgency as RoutingDecision["urgency"]),
          reasons: [...partial.reasons, `llm:${result.reason}`],
        };
        if (partial.category === "ignore") partial.ignore = true;
        if (!partial.ignore && !item.summary) {
          const { summary, tokens: t2 } = await summariseWithLlm(item, { ...result, category: partial.category ?? result.category, urgency: partial.urgency ?? result.urgency });
          tokens += t2;
          llmSummary = summary;
        }
      } catch (e) {
        // LLM failure must not lose the item: fall back to a safe default that reaches the digest.
        log.warn("router llm failed; using safe default", { itemId, error: String(e) });
        partial = { ...partial, category: partial.category ?? "decision", urgency: partial.urgency ?? 3, reasons: [...partial.reasons, "llm:failed"] };
      }
    }

    const decision = finalise(item, partial, llmSummary);
    const status: Status = decision.category === "ignore" ? "ignored" : "routed";
    const updated = await store.items.update(itemId, {
      category: decision.category,
      urgency: decision.urgency,
      ownerAgent: decision.ownerAgent,
      autonomy: decision.autonomy,
      summary: decision.summary,
      status,
    });
    return { result: updated, outcome: `${status}:${decision.category}/u${decision.urgency}/${decision.ownerAgent}/${decision.autonomy} [${decision.reasons.join(", ")}]`, tokens };
  });
}
