import { getStore } from "@/src/notion";
import type { Worker } from "./types";

/**
 * Tasker: creates tasks in the Mark Hub Tasks DB. Internal write → allowed
 * without approval (L2). The item still appears in the digest as a decision
 * if its category says so.
 */
export const taskerWorker: Worker = {
  name: "tasker",
  allowedActions: ["notion_task_create", "none"],
  handles: (item) => item.kind === "notion_assignment" || item.ownerAgent === "tasker",
  async run(item) {
    const task = await getStore().tasks.create({
      title: item.summary ?? item.title,
      status: "Todo",
      due: item.due,
      sourceItemId: item.id,
      notes: item.link,
    });
    return {
      patch: { status: "awaiting_mark", autonomy: "L2", proposedAction: { kind: "notion_task_create", title: task.title, due: task.due } , decisionNote: `Task created: ${task.id ?? ""}` },
      outcome: `task-created:${task.id ?? ""}`,
    };
  },
};
