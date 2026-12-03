import { thresholds } from "@/src/config/thresholds";
import type { Item } from "@/src/types/item";

export type Channel = "realtime" | "digest" | "hub_only" | "none";

export interface EscalationContext {
  insideWindow: boolean;
  pingsLastHour: number;
}

export interface EscalationDecision {
  channel: Channel;
  reason: string;
}

/**
 * Pure decision. Side effects live in deliver.ts.
 *  - urgency ≥ 5 → real-time (inside window, under the hourly cap), else digest
 *  - urgency 3–4 → next digest
 *  - urgency 1–2 or fyi → hub only
 *  - items not awaiting Mark → none
 */
export function decide(item: Item, ctx: EscalationContext): EscalationDecision {
  if (item.status !== "awaiting_mark") return { channel: "none", reason: `status ${item.status}` };
  if (item.category === "ignore") return { channel: "none", reason: "ignored" };
  const urgency = item.urgency ?? 3;
  if (item.category === "fyi" || urgency < thresholds.digestMinUrgency) return { channel: "hub_only", reason: `fyi/low urgency (${urgency})` };
  if (urgency >= thresholds.realtimeMinUrgency) {
    if (!ctx.insideWindow) return { channel: "digest", reason: "urgent but outside operating window; queued for 06:00 digest" };
    if (ctx.pingsLastHour >= thresholds.maxRealtimePingsPerHour) return { channel: "digest", reason: `ping budget used (${ctx.pingsLastHour}/h)` };
    return { channel: "realtime", reason: `urgency ${urgency}` };
  }
  return { channel: "digest", reason: `urgency ${urgency}` };
}

/** Which digest section an awaiting item belongs to. Undefined = hub only. */
export function digestSection(item: Item): "decisions" | "waitingAgents" | "drafts" | undefined {
  if (item.status !== "awaiting_mark") return undefined;
  if (item.category === "agent_waiting") return "waitingAgents";
  if (item.category === "fyi" || item.category === "ignore") return undefined;
  if ((item.urgency ?? 3) < thresholds.digestMinUrgency && !item.draft) return undefined;
  if (item.draft || item.proposedAction?.kind === "gmail_send_draft" || item.proposedAction?.kind === "slack_reply") return "drafts";
  return "decisions";
}
