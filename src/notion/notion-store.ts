import { requireEnv } from "@/src/config/env";
import type { Item, NewItem, Rule, RunLogEntry, Status, TaskRecord } from "@/src/types/item";
import { getNotion } from "./client";
import { itemPatchToProps, newItemToProps, pageToItem, pageToRule, pageToRunLog, pageToTask, ruleToProps, runLogToProps, taskToProps } from "./mappers";
import { ITEMS, RULES, RUNLOG } from "./schema";
import type { ItemQuery, ItemRepo, RuleRepo, RunLogQuery, RunLogRepo, Store, TaskRepo } from "./store";

type AnyFilter = Record<string, unknown>;
type Page = { id: string; properties: Record<string, unknown>; created_time?: string };

const TERMINAL: Status[] = ["done", "ignored", "rejected"];

async function queryAll(dataSourceId: string, filter: AnyFilter | undefined, limit: number, sorts?: AnyFilter[]): Promise<Page[]> {
  const notion = getNotion();
  const out: Page[] = [];
  let cursor: string | undefined;
  do {
    // Cast: the SDK's filter union is enormous; we build well-formed filters by hand.
    const res = await notion.dataSources.query({
      data_source_id: dataSourceId,
      filter: filter as never,
      sorts: sorts as never,
      start_cursor: cursor,
      page_size: Math.min(100, limit - out.length),
    });
    for (const r of res.results) if ("properties" in r) out.push(r as unknown as Page);
    cursor = res.has_more && res.next_cursor ? res.next_cursor : undefined;
  } while (cursor && out.length < limit);
  return out;
}

class NotionItemRepo implements ItemRepo {
  constructor(private readonly dsId: string) {}

  async create(item: NewItem): Promise<Item> {
    const created = item.created ?? new Date().toISOString();
    const page = await getNotion().pages.create({
      parent: { type: "data_source_id", data_source_id: this.dsId },
      properties: newItemToProps(item, created) as never,
    });
    return pageToItem(page as unknown as Page);
  }

  async get(id: string): Promise<Item | undefined> {
    try {
      const page = await getNotion().pages.retrieve({ page_id: id });
      if (!("properties" in page)) return undefined;
      return pageToItem(page as unknown as Page);
    } catch {
      return undefined;
    }
  }

  async findByExternalId(externalId: string): Promise<Item | undefined> {
    const pages = await queryAll(this.dsId, { property: ITEMS.externalId, rich_text: { equals: externalId } }, 1);
    return pages[0] ? pageToItem(pages[0]) : undefined;
  }

  async findRelated(keys: { threadKey?: string; fromId?: string }): Promise<Item[]> {
    const or: AnyFilter[] = [];
    if (keys.threadKey) or.push({ property: ITEMS.context, rich_text: { contains: `"threadKey":${JSON.stringify(keys.threadKey)}` } });
    if (keys.fromId) or.push({ property: ITEMS.context, rich_text: { contains: `"fromId":${JSON.stringify(keys.fromId)}` } });
    if (or.length === 0) return [];
    const openStatuses: Status[] = ["new", "routed", "drafted", "awaiting_mark", "approved", "snoozed"];
    const filter = { and: [{ or }, { or: openStatuses.map((s) => ({ property: ITEMS.status, select: { equals: s } })) }] };
    const pages = await queryAll(this.dsId, filter, 50);
    return pages.map(pageToItem);
  }

  async update(id: string, patch: Partial<Omit<Item, "id">>): Promise<Item> {
    const page = await getNotion().pages.update({ page_id: id, properties: itemPatchToProps(patch) as never });
    return pageToItem(page as unknown as Page);
  }

  async query(q: ItemQuery): Promise<Item[]> {
    const and: AnyFilter[] = [];
    if (q.status) {
      const statuses = Array.isArray(q.status) ? q.status : [q.status];
      and.push({ or: statuses.map((s) => ({ property: ITEMS.status, select: { equals: s } })) });
    }
    if (q.ownerAgent) and.push({ property: ITEMS.ownerAgent, select: { equals: q.ownerAgent } });
    if (q.source) and.push({ property: ITEMS.source, select: { equals: q.source } });
    if (q.dueBefore) and.push({ property: ITEMS.due, date: { on_or_before: q.dueBefore } });
    if (q.createdAfter) and.push({ property: ITEMS.created, date: { on_or_after: q.createdAfter } });
    const filter = and.length === 0 ? undefined : and.length === 1 ? and[0] : { and };
    const pages = await queryAll(this.dsId, filter, q.limit ?? 200, [{ property: ITEMS.created, direction: "descending" }]);
    return pages.map(pageToItem);
  }

  async listOpen(): Promise<Item[]> {
    const open = (["new", "routed", "drafted", "awaiting_mark", "approved", "snoozed"] as Status[]).filter((s) => !TERMINAL.includes(s));
    return this.query({ status: open, limit: 500 });
  }

  async addRelated(id: string, relatedId: string): Promise<void> {
    const item = await this.get(id);
    if (!item) return;
    if (item.relatedIds.includes(relatedId)) return;
    await this.update(id, { relatedIds: [...item.relatedIds, relatedId] });
  }
}

class NotionRuleRepo implements RuleRepo {
  constructor(private readonly dsId: string) {}
  async listActive(): Promise<Rule[]> {
    const pages = await queryAll(this.dsId, { property: RULES.status, select: { equals: "Active" } }, 500);
    return pages.map(pageToRule);
  }
  async listAll(): Promise<Rule[]> {
    const pages = await queryAll(this.dsId, undefined, 500, [{ property: RULES.created, direction: "descending" }]);
    return pages.map(pageToRule);
  }
  async create(rule: Omit<Rule, "id" | "created">): Promise<Rule> {
    const created = new Date().toISOString();
    const page = await getNotion().pages.create({
      parent: { type: "data_source_id", data_source_id: this.dsId },
      properties: ruleToProps(rule, created) as never,
    });
    return pageToRule(page as unknown as Page);
  }
  async setStatus(id: string, status: Rule["status"]): Promise<void> {
    await getNotion().pages.update({ page_id: id, properties: { [RULES.status]: { select: { name: status } } } as never });
  }
}

class NotionTaskRepo implements TaskRepo {
  constructor(private readonly dsId: string) {}
  async create(task: TaskRecord): Promise<TaskRecord> {
    const page = await getNotion().pages.create({
      parent: { type: "data_source_id", data_source_id: this.dsId },
      properties: taskToProps(task) as never,
    });
    return pageToTask(page as unknown as Page);
  }
  async list(): Promise<TaskRecord[]> {
    const pages = await queryAll(this.dsId, undefined, 200);
    return pages.map(pageToTask);
  }
}

class NotionRunLogRepo implements RunLogRepo {
  constructor(private readonly dsId: string) {}
  async start(entry: Omit<RunLogEntry, "id" | "finished">): Promise<RunLogEntry> {
    return this.record(entry);
  }
  async record(entry: Omit<RunLogEntry, "id">): Promise<RunLogEntry> {
    const page = await getNotion().pages.create({
      parent: { type: "data_source_id", data_source_id: this.dsId },
      properties: runLogToProps(entry) as never,
    });
    return pageToRunLog(page as unknown as Page);
  }
  async finish(id: string, patch: Pick<RunLogEntry, "finished" | "outcome"> & Partial<Pick<RunLogEntry, "tokens" | "error">>): Promise<void> {
    const props: Record<string, unknown> = {
      [RUNLOG.finished]: { date: patch.finished ? { start: patch.finished } : null },
      [RUNLOG.outcome]: { rich_text: [{ type: "text", text: { content: patch.outcome.slice(0, 2000) } }] },
    };
    if (patch.tokens !== undefined) props[RUNLOG.tokens] = { number: patch.tokens };
    if (patch.error !== undefined) props[RUNLOG.error] = { rich_text: [{ type: "text", text: { content: patch.error.slice(0, 2000) } }] };
    await getNotion().pages.update({ page_id: id, properties: props as never });
  }
  async query(q: RunLogQuery): Promise<RunLogEntry[]> {
    const and: AnyFilter[] = [];
    if (q.agent) and.push({ property: RUNLOG.agent, select: { equals: q.agent } });
    if (q.since) and.push({ property: RUNLOG.started, date: { on_or_after: q.since } });
    if (q.outcomePrefix) and.push({ property: RUNLOG.outcome, rich_text: { starts_with: q.outcomePrefix } });
    const filter = and.length === 0 ? undefined : and.length === 1 ? and[0] : { and };
    const pages = await queryAll(this.dsId, filter, q.limit ?? 200, [{ property: RUNLOG.started, direction: "descending" }]);
    return pages.map(pageToRunLog);
  }
}

export function createNotionStore(): Store {
  return {
    items: new NotionItemRepo(requireEnv("NOTION_ITEMS_DS_ID")),
    rules: new NotionRuleRepo(requireEnv("NOTION_RULES_DS_ID")),
    tasks: new NotionTaskRepo(requireEnv("NOTION_TASKS_DS_ID")),
    runLog: new NotionRunLogRepo(requireEnv("NOTION_RUNLOG_DS_ID")),
  };
}
