import { thresholds } from "@/src/config/thresholds";
import type { Autonomy, Category, Item, OwnerAgent, Urgency } from "@/src/types/item";
import type { PartialDecision, RoutingDecision } from "./types";

/** Default owner per category/kind. */
export function defaultOwner(category: Category, item: Item): OwnerAgent {
  switch (category) {
    case "reply_needed":
      return item.source === "Slack" || item.source === "Gmail" ? "drafter" : "none";
    case "decision":
      if (item.kind.startsWith("calendar")) return "scheduler";
      if (item.kind === "notion_assignment") return "tasker";
      return "none";
    case "waiting_on_others":
      return "chaser";
    case "agent_waiting":
      return "reminder";
    case "fyi":
    case "ignore":
    default:
      return "none";
  }
}

/** Categories whose default handling is internal only, so L2 is acceptable. */
const INTERNAL_CATEGORIES: ReadonlySet<Category> = new Set(["fyi", "ignore", "agent_waiting"]);

/**
 * Policy clamps. Hard rules live here, not in the LLM:
 *  - anything outbound is at most L1 (draft and await approval)
 *  - L2 only for internal-only categories / the Tasker
 *  - urgency 5 only when a rule or a time check confirmed it (meeting <60 min, exec sender)
 */
export function finalise(item: Item, d: PartialDecision, llmSummary?: string): RoutingDecision {
  const category: Category = d.ignore ? "ignore" : (d.category ?? "fyi");
  let urgency: Urgency = d.urgency ?? 3;
  const ownerAgent: OwnerAgent = d.ownerAgent ?? defaultOwner(category, item);

  const execSender = thresholds.execSenders.some((s) => {
    const needle = s.toLowerCase();
    return (item.context?.fromId ?? "").toLowerCase().includes(needle) || (item.context?.from ?? "").toLowerCase().includes(needle);
  });
  const meetingSoon = typeof item.context?.meta?.minutesToStart === "number" && (item.context.meta.minutesToStart as number) <= thresholds.meetingSoonMinutes;
  if (urgency === 5 && !d.urgencyConfirmed && !execSender && !meetingSoon) {
    urgency = 4;
    d.reasons.push("policy:urgency5-needs-confirmation");
  }
  if (execSender && urgency < 5 && category !== "ignore" && category !== "fyi") {
    urgency = 5;
    d.reasons.push("policy:exec-sender");
  }
  if (category === "ignore") urgency = 1;

  let autonomy: Autonomy = d.autonomy ?? "L1";
  if (autonomy === "L2" && !(INTERNAL_CATEGORIES.has(category) || ownerAgent === "tasker")) {
    autonomy = "L1";
    d.reasons.push("policy:no-L2-for-outbound");
  }
  if (category === "fyi" || category === "ignore") autonomy = autonomy === "L2" ? "L2" : "L0";

  const summary = (d.summary ?? llmSummary ?? item.summary ?? item.title).trim();
  return { category, urgency, ownerAgent, autonomy, summary, reasons: d.reasons, urgencyConfirmed: d.urgencyConfirmed };
}
