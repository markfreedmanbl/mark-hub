/**
 * Importing this module registers the default store factory: Notion when the
 * data source ids are configured, otherwise the in-memory store (dev/tests).
 */
import { env } from "@/src/config/env";
import { log } from "@/src/lib/logger";
import { isDemo, seedDemo } from "@/src/dev/demo";
import { createMemoryStore } from "./memory-store";
import { createNotionStore } from "./notion-store";
import { getStore, setStore, setStoreFactory } from "./store";

setStoreFactory(() => {
  const e = env();
  if (e.NOTION_TOKEN && e.NOTION_ITEMS_DS_ID && e.NOTION_RULES_DS_ID && e.NOTION_TASKS_DS_ID && e.NOTION_RUNLOG_DS_ID) {
    return createNotionStore();
  }
  log.warn("Notion not configured; using in-memory store (state is lost on restart)");
  const mem = createMemoryStore();
  if (isDemo()) void seedDemo(mem);
  return mem;
});

export { getStore, setStore };
export type { Store, ItemRepo, RuleRepo, TaskRepo, RunLogRepo, ItemQuery, RunLogQuery } from "./store";
