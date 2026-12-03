import { thresholds } from "@/src/config/thresholds";
import { sha256, stableStringify } from "@/src/lib/hash";
import { EXTERNAL_ACTION_KINDS, type ActionKind, type ProposedAction } from "@/src/types/item";

/**
 * THE HARD-RULE GUARD.
 *
 * Every external side effect goes through `assertAllowed` before it runs
 * (see ./execute.ts). An external action needs an Approval that
 *   - was issued by Mark (via a button, typed or voiced command)
 *   - matches the exact action payload (hash), so an edited draft needs a fresh approval
 *   - is younger than thresholds.approvalTtlHours
 *   - has not been consumed already (checked by the caller via `consumedHashes`)
 * There are no standing approvals and no way to mark an action as pre-approved.
 */

export type ApprovalVia = "slack_button" | "slack_text" | "hub" | "voice";

export interface Approval {
  itemId: string;
  actionHash: string;
  approvedAt: string; // ISO
  via: ApprovalVia;
  by: "mark";
}

export class GuardError extends Error {
  constructor(message: string, readonly code: "approval_required" | "approval_mismatch" | "approval_expired" | "approval_consumed" | "unknown_action") {
    super(message);
    this.name = "GuardError";
  }
}

export function isExternal(action: ProposedAction): boolean {
  return EXTERNAL_ACTION_KINDS.has(action.kind);
}

export function actionHash(itemId: string, action: ProposedAction): string {
  return sha256(`${itemId}|${stableStringify(action)}`);
}

export function createApproval(itemId: string, action: ProposedAction, via: ApprovalVia, now: Date = new Date()): Approval {
  return { itemId, actionHash: actionHash(itemId, action), approvedAt: now.toISOString(), via, by: "mark" };
}

export interface GuardContext {
  now?: Date;
  /** Hashes already executed; the caller keeps these in the Run Log. */
  consumedHashes?: ReadonlySet<string>;
  /** Actions the Item's owner worker is allowed to propose. */
  allowedKinds?: ReadonlySet<ActionKind>;
}

/**
 * Throws GuardError unless the action may run. Internal actions pass without
 * an approval; external ones need a valid one.
 */
export function assertAllowed(itemId: string, action: ProposedAction, approval: Approval | undefined, ctx: GuardContext = {}): void {
  const now = ctx.now ?? new Date();
  if (ctx.allowedKinds && !ctx.allowedKinds.has(action.kind)) {
    throw new GuardError(`Action ${action.kind} is not allowed for this item`, "unknown_action");
  }
  if (!isExternal(action)) return;
  if (!approval) throw new GuardError(`External action ${action.kind} requires Mark's approval`, "approval_required");
  if (approval.by !== "mark") throw new GuardError("Approval must come from Mark", "approval_required");
  if (approval.itemId !== itemId) throw new GuardError("Approval is for a different item", "approval_mismatch");
  const expected = actionHash(itemId, action);
  if (approval.actionHash !== expected) throw new GuardError("Approval does not match this exact action (was it edited?)", "approval_mismatch");
  const ageMs = now.getTime() - Date.parse(approval.approvedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > thresholds.approvalTtlHours * 3600_000) {
    throw new GuardError("Approval has expired", "approval_expired");
  }
  if (ctx.consumedHashes?.has(expected)) throw new GuardError("Approval already used", "approval_consumed");
}
