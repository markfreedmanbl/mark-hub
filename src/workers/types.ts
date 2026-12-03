import type { ActionKind, Item, OwnerAgent } from "@/src/types/item";

export interface WorkerResult {
  /** Fields to write back to the Item (status included). */
  patch: Partial<Omit<Item, "id">>;
  outcome: string;
  tokens?: number;
}

export interface Worker {
  readonly name: OwnerAgent;
  /** Actions this worker may propose. The command parser validates against the same list. */
  readonly allowedActions: readonly ActionKind[];
  handles(item: Item): boolean;
  run(item: Item, now: Date): Promise<WorkerResult>;
}
