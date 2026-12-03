import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { withRunLog } from "@/src/notion/runlog";
import type { Item } from "@/src/types/item";
import { workerFor } from "./registry";

export { workers, workerFor, workerByName, allowedActionsFor } from "./registry";
export { reminderDue, reminderSchedule } from "./reminder";

/**
 * Run the owner worker for a routed item. Idempotent: only `routed` items are
 * processed. Items with no worker go straight to awaiting_mark so the
 * escalator can still surface them (or keep them hub-only).
 */
export async function runWorker(itemId: string, now: Date = new Date()): Promise<Item | undefined> {
  const store = getStore();
  const item = await store.items.get(itemId);
  if (!item) return undefined;
  if (item.status !== "routed") return item;

  const worker = workerFor(item);
  if (!worker) {
    return store.items.update(itemId, { status: "awaiting_mark", ownerAgent: "none" });
  }
  return withRunLog(worker.name, itemId, async () => {
    try {
      const res = await worker.run(item, now);
      const updated = await store.items.update(itemId, { ...res.patch, ownerAgent: worker.name });
      return { result: updated, outcome: res.outcome, tokens: res.tokens };
    } catch (e) {
      // A worker failure must not lose the item: park it for Mark with a note.
      log.warn("worker failed; parking item", { itemId, worker: worker.name, error: String(e) });
      const updated = await store.items.update(itemId, { status: "awaiting_mark", decisionNote: `Worker ${worker.name} failed: ${String(e).slice(0, 300)}` });
      return { result: updated, outcome: `error-parked: ${String(e).slice(0, 200)}` };
    }
  });
}
