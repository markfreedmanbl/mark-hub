import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { withRunLog } from "@/src/notion/runlog";
import type { Item, Rule, RuleCondition, RuleEffect } from "@/src/types/item";

export interface Proposal {
  name: string;
  condition: RuleCondition;
  effect: RuleEffect;
  evidence: string;
}

/**
 * Pure: turn the last N weeks of decided items into rule proposals.
 *  - a sender rejected ≥3 times and never approved → auto-ignore
 *  - drafts for a (source, sender) approved unchanged ≥ 5 times at ≥ 90% → note "promote" (autonomy stays L1 for outbound by policy)
 *  - a sender whose items Mark acted on within 30 min ≥ 3 times → urgencyDelta +1
 * Proposals never activate themselves (DECISIONS.md).
 */
export function proposeRules(items: Item[], existing: Rule[]): Proposal[] {
  const bySender = new Map<string, Item[]>();
  for (const it of items) {
    const key = it.context?.fromId ?? it.context?.from;
    if (!key || !it.decision) continue;
    bySender.set(key, [...(bySender.get(key) ?? []), it]);
  }
  const known = new Set(existing.map((r) => r.name));
  const out: Proposal[] = [];
  for (const [sender, list] of bySender) {
    const rejected = list.filter((i) => i.decision === "rejected").length;
    const approved = list.filter((i) => i.decision === "approved_unchanged" || i.decision === "edited").length;
    const unchanged = list.filter((i) => i.decision === "approved_unchanged" && i.draft).length;
    const drafts = list.filter((i) => i.draft && (i.decision === "approved_unchanged" || i.decision === "edited" || i.decision === "rejected")).length;
    const fast = list.filter((i) => i.decision && i.decision !== "snoozed" && i.lastReminded && Date.parse(i.lastReminded) - Date.parse(i.created) < 30 * 60_000).length;

    const ignoreName = `auto-ignore sender ${sender}`;
    if (rejected >= 3 && approved === 0 && !known.has(ignoreName)) {
      out.push({ name: ignoreName, condition: { from: sender }, effect: { ignore: true, note: "learned" }, evidence: `${rejected} rejected, 0 approved in the review window` });
    }
    const promoteName = `trust drafts for ${sender}`;
    if (drafts >= 5 && unchanged / drafts >= 0.9 && !known.has(promoteName)) {
      out.push({ name: promoteName, condition: { from: sender }, effect: { autonomy: "L2", note: `drafts approved unchanged ${unchanged}/${drafts}; policy keeps outbound at L1` }, evidence: `${unchanged}/${drafts} drafts approved unchanged` });
    }
    const raiseName = `raise urgency for ${sender}`;
    if (fast >= 3 && !known.has(raiseName)) {
      out.push({ name: raiseName, condition: { from: sender }, effect: { urgencyDelta: 1, note: "Mark acts on these quickly" }, evidence: `${fast} items handled within 30 min` });
    }
  }
  return out;
}

export async function runWeeklyLearning(now: Date = new Date()): Promise<{ proposed: number; names: string[] }> {
  return withRunLog("learning", undefined, async () => {
    const store = getStore();
    const since = new Date(now.getTime() - 28 * 86400_000).toISOString();
    const items = (await store.items.query({ createdAfter: since, limit: 1000 })).filter((i) => i.decision);
    const existing = await store.rules.listAll();
    const proposals = proposeRules(items, existing);
    for (const p of proposals) await store.rules.create({ name: p.name, condition: p.condition, effect: p.effect, status: "Proposed", evidence: p.evidence });
    log.info("learning proposals written", { count: proposals.length });
    return { result: { proposed: proposals.length, names: proposals.map((p) => p.name) }, outcome: `proposed:${proposals.length}` };
  });
}
