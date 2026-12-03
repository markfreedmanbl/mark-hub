/**
 * In-memory Store used by tests and by `pnpm dev` when Notion is not configured.
 * Same semantics as the Notion store, including the "open statuses" query.
 */
import type { Item, NewItem, Rule, RunLogEntry, Status, TaskRecord } from "@/src/types/item";
import type { ItemQuery, ItemRepo, RuleRepo, RunLogQuery, RunLogRepo, Store, TaskRepo } from "./store";

let counter = 0;
const nextId = (p: string) => `${p}_${(++counter).toString().padStart(4, "0")}`;

export class MemoryItemRepo implements ItemRepo {
  readonly rows = new Map<string, Item>();
  now: () => Date = () => new Date();

  async create(item: NewItem): Promise<Item> {
    const full: Item = {
      status: "new",
      ownerAgent: "router",
      autonomy: "L1",
      ...item,
      id: nextId("item"),
      created: item.created ?? this.now().toISOString(),
      reminderCount: 0,
      relatedIds: [],
    };
    this.rows.set(full.id, full);
    return structuredClone(full);
  }
  async get(id: string): Promise<Item | undefined> {
    const r = this.rows.get(id);
    return r ? structuredClone(r) : undefined;
  }
  async findByExternalId(externalId: string): Promise<Item | undefined> {
    for (const r of this.rows.values()) if (r.externalId === externalId) return structuredClone(r);
    return undefined;
  }
  async findRelated(keys: { threadKey?: string; fromId?: string }): Promise<Item[]> {
    const open: Status[] = ["new", "routed", "drafted", "awaiting_mark", "approved", "snoozed"];
    return [...this.rows.values()]
      .filter((r) => open.includes(r.status))
      .filter((r) => (keys.threadKey && r.context?.threadKey === keys.threadKey) || (keys.fromId && r.context?.fromId === keys.fromId))
      .map((r) => structuredClone(r));
  }
  async update(id: string, patch: Partial<Omit<Item, "id">>): Promise<Item> {
    const r = this.rows.get(id);
    if (!r) throw new Error(`item ${id} not found`);
    const next = { ...r, ...patch, id };
    this.rows.set(id, next);
    return structuredClone(next);
  }
  async query(q: ItemQuery): Promise<Item[]> {
    const statuses = q.status ? (Array.isArray(q.status) ? q.status : [q.status]) : undefined;
    const out = [...this.rows.values()]
      .filter((r) => !statuses || statuses.includes(r.status))
      .filter((r) => !q.ownerAgent || r.ownerAgent === q.ownerAgent)
      .filter((r) => !q.source || r.source === q.source)
      .filter((r) => !q.dueBefore || (r.due && r.due <= q.dueBefore))
      .filter((r) => !q.createdAfter || r.created >= q.createdAfter)
      .sort((a, b) => (a.created < b.created ? 1 : -1))
      .slice(0, q.limit ?? 200);
    return structuredClone(out);
  }
  async listOpen(): Promise<Item[]> {
    const open: Status[] = ["new", "routed", "drafted", "awaiting_mark", "approved", "snoozed"];
    return this.query({ status: open, limit: 500 });
  }
  async addRelated(id: string, relatedId: string): Promise<void> {
    const r = this.rows.get(id);
    if (r && !r.relatedIds.includes(relatedId)) r.relatedIds.push(relatedId);
  }
}

export class MemoryRuleRepo implements RuleRepo {
  readonly rows = new Map<string, Rule>();
  async listActive(): Promise<Rule[]> {
    return [...this.rows.values()].filter((r) => r.status === "Active").map((r) => structuredClone(r));
  }
  async listAll(): Promise<Rule[]> {
    return [...this.rows.values()].map((r) => structuredClone(r));
  }
  async create(rule: Omit<Rule, "id" | "created">): Promise<Rule> {
    const full: Rule = { ...rule, id: nextId("rule"), created: new Date().toISOString() };
    this.rows.set(full.id, full);
    return structuredClone(full);
  }
  async setStatus(id: string, status: Rule["status"]): Promise<void> {
    const r = this.rows.get(id);
    if (r) r.status = status;
  }
}

export class MemoryTaskRepo implements TaskRepo {
  readonly rows: TaskRecord[] = [];
  async create(task: TaskRecord): Promise<TaskRecord> {
    const full = { ...task, id: nextId("task") };
    this.rows.push(full);
    return structuredClone(full);
  }
  async list(): Promise<TaskRecord[]> {
    return structuredClone(this.rows);
  }
}

export class MemoryRunLogRepo implements RunLogRepo {
  readonly rows = new Map<string, RunLogEntry>();
  async start(entry: Omit<RunLogEntry, "id" | "finished">): Promise<RunLogEntry> {
    return this.record(entry);
  }
  async record(entry: Omit<RunLogEntry, "id">): Promise<RunLogEntry> {
    const full = { ...entry, id: nextId("log") };
    this.rows.set(full.id, full);
    return structuredClone(full);
  }
  async finish(id: string, patch: Pick<RunLogEntry, "finished" | "outcome"> & Partial<Pick<RunLogEntry, "tokens" | "error">>): Promise<void> {
    const r = this.rows.get(id);
    if (r) Object.assign(r, patch);
  }
  async query(q: RunLogQuery): Promise<RunLogEntry[]> {
    return [...this.rows.values()]
      .filter((r) => !q.agent || r.agent === q.agent)
      .filter((r) => !q.since || r.started >= q.since)
      .filter((r) => !q.outcomePrefix || r.outcome.startsWith(q.outcomePrefix))
      .sort((a, b) => (a.started < b.started ? 1 : -1))
      .slice(0, q.limit ?? 200)
      .map((r) => structuredClone(r));
  }
}

export function createMemoryStore(): Store & { items: MemoryItemRepo; rules: MemoryRuleRepo; tasks: MemoryTaskRepo; runLog: MemoryRunLogRepo } {
  return {
    items: new MemoryItemRepo(),
    rules: new MemoryRuleRepo(),
    tasks: new MemoryTaskRepo(),
    runLog: new MemoryRunLogRepo(),
  };
}
