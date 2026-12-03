import { log } from "@/src/lib/logger";
import { runPipeline } from "./pipeline";

/**
 * Start pipeline runs for new items. Uses Vercel Workflow when available
 * (durable, retried); otherwise runs the synchronous pipeline in-process.
 * Set WORKFLOW_DISABLED=1 to force the in-process path (tests, local dev
 * without the workflow dev server).
 */
export async function startPipelines(itemIds: string[]): Promise<void> {
  if (!itemIds.length) return;
  const useWorkflow = process.env.WORKFLOW_DISABLED !== "1" && (process.env.VERCEL === "1" || process.env.WORKFLOW_FORCE === "1");
  for (const id of itemIds) {
    if (useWorkflow) {
      try {
        const { start } = await import("workflow/api");
        const { processItemWorkflow } = await import("./process-item");
        await start(processItemWorkflow, [id]);
        continue;
      } catch (e) {
        log.warn("workflow start failed; running pipeline inline", { itemId: id, error: String(e) });
      }
    }
    await runPipeline(id).catch((e) => log.error("pipeline failed", { itemId: id, error: String(e) }));
  }
}
