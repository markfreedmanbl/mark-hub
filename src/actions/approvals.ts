import { parseSnoozeUntil, tomorrowWindowOpen } from "@/src/config/window";
import { getStore } from "@/src/notion";
import { withRunLog } from "@/src/notion/runlog";
import type { Item, ProposedAction } from "@/src/types/item";
import { executeAction } from "./execute";
import { createApproval, GuardError, type ApprovalVia } from "./guard";

export interface DecisionOutcome {
  ok: boolean;
  item: Item;
  message: string;
}

/** Replace the draft text inside an action when Mark edited it. */
export function actionWithDraft(action: ProposedAction | undefined, draft: string | undefined): ProposedAction | undefined {
  if (!action || draft === undefined) return action;
  if (action.kind === "slack_reply" || action.kind === "slack_nudge") return { ...action, text: draft };
  return action; // Gmail drafts are edited in Gmail; the draft id stays the same.
}

/**
 * Mark approved an item (optionally with an edited draft). Records the decision,
 * executes the proposed action through the guard, and closes the item.
 */
export async function approveItem(itemId: string, via: ApprovalVia, editedDraft?: string, now: Date = new Date()): Promise<DecisionOutcome> {
  const store = getStore();
  const item = await store.items.get(itemId);
  if (!item) throw new Error(`item ${itemId} not found`);
  if (item.status === "done") return { ok: true, item, message: "Already done." };

  const edited = editedDraft !== undefined && editedDraft.trim() !== (item.draft ?? "").trim();
  const action = actionWithDraft(item.proposedAction, edited ? editedDraft : undefined) ?? { kind: "none" };
  const decision = edited ? "edited" : "approved_unchanged";
  const decisionNote = edited ? `Edited before approval. Original: ${(item.draft ?? "").slice(0, 500)}` : undefined;

  return withRunLog<DecisionOutcome>("approval", itemId, async () => {
    const approved = await store.items.update(itemId, { status: "approved", decision, decisionNote, draft: edited ? editedDraft : item.draft, proposedAction: action });
    try {
      await executeAction(approved, action, createApproval(itemId, action, via, now), now);
    } catch (e) {
      const msg = e instanceof GuardError ? `Blocked by guard: ${e.message}` : `Action failed: ${String(e).slice(0, 200)}`;
      const back = await store.items.update(itemId, { status: "awaiting_mark", decisionNote: msg });
      return { result: { ok: false, item: back, message: msg }, outcome: `failed:${msg}` };
    }
    const done = await store.items.update(itemId, { status: "done" });
    return { result: { ok: true, item: done, message: action.kind === "none" ? "Marked done." : `Done: ${action.kind.replace(/_/g, " ")}.` }, outcome: `executed:${action.kind}:${decision}` };
  });
}

export async function rejectItem(itemId: string, note?: string): Promise<DecisionOutcome> {
  const store = getStore();
  const item = await store.items.update(itemId, { status: "rejected", decision: "rejected", decisionNote: note });
  return { ok: true, item, message: "Rejected." };
}

export async function snoozeItem(itemId: string, until: Date | string, now: Date = new Date()): Promise<DecisionOutcome> {
  const store = getStore();
  const when = typeof until === "string" ? (until === "tomorrow" ? tomorrowWindowOpen(now) : parseSnoozeUntil(until, now)) : until;
  if (!when) {
    const item = await store.items.get(itemId);
    return { ok: false, item: item!, message: `Could not understand snooze time "${until}".` };
  }
  const item = await store.items.update(itemId, { status: "snoozed", decision: "snoozed", due: when.toISOString() });
  return { ok: true, item, message: `Snoozed until ${when.toISOString()}.` };
}

/** Mark marked something as handled without an action (e.g. acknowledged a completed Popper run). */
export async function markDone(itemId: string, note?: string): Promise<DecisionOutcome> {
  const item = await getStore().items.update(itemId, { status: "done", decision: "approved_unchanged", decisionNote: note });
  return { ok: true, item, message: "Done." };
}

/** Wake snoozed items whose time has come. Called by the tick. */
export async function wakeSnoozed(now: Date = new Date()): Promise<Item[]> {
  const store = getStore();
  const due = await store.items.query({ status: "snoozed", dueBefore: now.toISOString(), limit: 100 });
  const woken: Item[] = [];
  for (const it of due) woken.push(await store.items.update(it.id, { status: "awaiting_mark", due: undefined }));
  return woken;
}
