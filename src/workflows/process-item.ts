import { escalateItem } from "@/src/escalator/deliver";
import { routeItem } from "@/src/router";
import { runWorker } from "@/src/workers";

/**
 * Durable per-item pipeline on Vercel Workflow. Each step is retried by the
 * runtime; the steps are idempotent on item status.
 *
 * Phase 2 TODO: insert `await approvalHook.create({ token: `approval:${itemId}` })`
 * between work and escalate for L1 items so the run pauses until Mark
 * approves (resumed from the interactions route via approvalHook.resume).
 */
export async function processItemWorkflow(itemId: string): Promise<void> {
  "use workflow";
  await routeStep(itemId);
  await workStep(itemId);
  await escalateStep(itemId);
}

async function routeStep(itemId: string) {
  "use step";
  await routeItem(itemId);
}

async function workStep(itemId: string) {
  "use step";
  await runWorker(itemId);
}

async function escalateStep(itemId: string) {
  "use step";
  await escalateItem(itemId);
}
