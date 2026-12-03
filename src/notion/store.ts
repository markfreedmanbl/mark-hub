import type { Item, NewItem, OwnerAgent, Rule, RunLogEntry, Source, Status, TaskRecord } from "@/src/types/item";

export interface ItemQuery {
  status?: Status | Status[];
  ownerAgent?: OwnerAgent;
  source?: Source;
  dueBefore?: string; // ISO
  createdAfter?: string; // ISO
  limit?: number;
}

export interface ItemRepo {
  create(item: NewItem): Promise<Item>;
  get(id: string): Promise<Item | undefined>;
  findByExternalId(externalId: string): Promise<Item | undefined>;
  /** Open items whose context.threadKey or context.fromId matches (for linking). */
  findRelated(keys: { threadKey?: string; fromId?: string }): Promise<Item[]>;
  update(id: string, patch: Partial<Omit<Item, "id">>): Promise<Item>;
  query(q: ItemQuery): Promise<Item[]>;
  /** Items in a non-terminal status (anything but done/ignored/rejected). */
  listOpen(): Promise<Item[]>;
  addRelated(id: string, relatedId: string): Promise<void>;
}

export interface RuleRepo {
  listActive(): Promise<Rule[]>;
  listAll(): Promise<Rule[]>;
  create(rule: Omit<Rule, "id" | "created">): Promise<Rule>;
  setStatus(id: string, status: Rule["status"]): Promise<void>;
}

export interface TaskRepo {
  create(task: TaskRecord): Promise<TaskRecord>;
  list(): Promise<TaskRecord[]>;
}

export interface RunLogQuery {
  agent?: string;
  since?: string; // ISO (Started >= since)
  outcomePrefix?: string;
  limit?: number;
}

export interface RunLogRepo {
  start(entry: Omit<RunLogEntry, "id" | "finished">): Promise<RunLogEntry>;
  finish(id: string, patch: Pick<RunLogEntry, "finished" | "outcome"> & Partial<Pick<RunLogEntry, "tokens" | "error">>): Promise<void>;
  /** One-shot entry (started = finished). Used for system markers like digest-sent. */
  record(entry: Omit<RunLogEntry, "id">): Promise<RunLogEntry>;
  query(q: RunLogQuery): Promise<RunLogEntry[]>;
}

export interface Store {
  items: ItemRepo;
  rules: RuleRepo;
  tasks: TaskRepo;
  runLog: RunLogRepo;
}

let current: Store | undefined;
let factory: (() => Store) | undefined;

export function setStore(store: Store | undefined): void {
  current = store;
}

export function setStoreFactory(f: () => Store): void {
  factory = f;
}

export function getStore(): Store {
  if (current) return current;
  if (!factory) throw new Error("No store configured. Import '@/src/notion' to register the Notion store.");
  current = factory();
  return current;
}
