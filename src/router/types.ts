import type { Autonomy, Category, OwnerAgent, Urgency } from "@/src/types/item";

export interface RoutingDecision {
  category: Category;
  urgency: Urgency;
  ownerAgent: OwnerAgent;
  autonomy: Autonomy;
  summary: string;
  /** Why: rule names and/or "llm". Shown in the Run Log outcome. */
  reasons: string[];
  /** True when a rule (not the LLM) set urgency; only then may urgency 5 stand. */
  urgencyConfirmed: boolean;
}

export type PartialDecision = Partial<Omit<RoutingDecision, "reasons" | "urgencyConfirmed">> & { reasons: string[]; urgencyConfirmed: boolean; ignore?: boolean };
