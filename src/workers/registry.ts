import type { ActionKind, Item, OwnerAgent } from "@/src/types/item";
import { chaserWorker } from "./chaser";
import { drafterWorker } from "./drafter";
import { reminderWorker } from "./reminder";
import { schedulerWorker } from "./scheduler";
import { taskerWorker } from "./tasker";
import type { Worker } from "./types";

export const workers: Worker[] = [reminderWorker, drafterWorker, taskerWorker, schedulerWorker, chaserWorker];

export function workerFor(item: Item): Worker | undefined {
  return workers.find((w) => w.name === item.ownerAgent) ?? workers.find((w) => w.handles(item));
}

export function workerByName(name: OwnerAgent): Worker | undefined {
  return workers.find((w) => w.name === name);
}

/** Actions Mark may take on an item: the owner worker's list plus the universal internal ones. */
export function allowedActionsFor(item: Item): ReadonlySet<ActionKind> {
  const w = workerByName(item.ownerAgent);
  const set = new Set<ActionKind>(["none", "notify_mark"]);
  for (const a of w?.allowedActions ?? []) set.add(a);
  return set;
}
