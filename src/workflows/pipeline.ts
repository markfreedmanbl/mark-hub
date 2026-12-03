import { escalateItem } from "@/src/escalator/deliver";
import { notifyErrorThrottled } from "@/src/escalator/deliver";
import { routeItem } from "@/src/router";
import { runWorker } from "@/src/workers";

/**
 * Synchronous pipeline: route → work → escalate. Each step is idempotent on
 * the Item's status, so re-running after a crash is safe. The durable
 * workflow (process-item.ts) wraps these same steps.
 */
export async function runPipeline(itemId: string, now: Date = new Date()): Promise<void> {
  try {
    await routeItem(itemId);
    await runWorker(itemId, now);
    await escalateItem(itemId, now);
  } catch (e) {
    await notifyErrorThrottled(`pipeline:${itemId}`, e, now);
    throw e;
  }
}
