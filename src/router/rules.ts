import type { Item, Rule, RuleCondition, Urgency } from "@/src/types/item";
import type { PartialDecision } from "./types";

function asList<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

/** Substring (case-insensitive) or /regex/ match. */
export function textMatches(haystack: string | undefined, needle: string): boolean {
  if (!haystack) return false;
  const m = needle.match(/^\/(.+)\/([a-z]*)$/);
  if (m) {
    try {
      return new RegExp(m[1]!, m[2] ?? "").test(haystack);
    } catch {
      return false;
    }
  }
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

/** Pure: does a rule condition match an item? All present matchers must match (AND); lists are OR. */
export function conditionMatches(cond: RuleCondition, item: Item): boolean {
  const sources = asList(cond.source);
  if (sources.length && !sources.includes(item.source)) return false;
  const kinds = asList(cond.kind);
  if (kinds.length && !kinds.includes(item.kind)) return false;
  const from = asList(cond.from);
  if (from.length && !from.some((f) => textMatches(item.context?.from, f) || textMatches(item.context?.fromId, f))) return false;
  const title = asList(cond.titleContains);
  if (title.length && !title.some((t) => textMatches(item.title, t))) return false;
  const body = asList(cond.bodyContains);
  if (body.length && !body.some((b) => textMatches(item.context?.body, b))) return false;
  const channel = asList(cond.channel);
  if (channel.length && !channel.some((c) => textMatches(String(item.context?.meta?.channel ?? ""), c))) return false;
  return true;
}

const clampUrgency = (n: number): Urgency => Math.min(5, Math.max(1, Math.round(n))) as Urgency;

/**
 * Pure: apply Active rules in order. Later rules override earlier ones for the
 * same field; urgencyDelta accumulates. Returns a partial decision.
 */
export function applyRules(item: Item, rules: Rule[], base: PartialDecision = { reasons: [], urgencyConfirmed: false }): PartialDecision {
  const out: PartialDecision = { ...base, reasons: [...base.reasons] };
  let delta = 0;
  for (const rule of rules) {
    if (rule.status !== "Active") continue;
    if (!conditionMatches(rule.condition, item)) continue;
    const e = rule.effect;
    out.reasons.push(`rule:${rule.name}`);
    if (e.ignore) {
      out.ignore = true;
      out.category = "ignore";
    }
    if (e.category) out.category = e.category;
    if (e.urgency) {
      out.urgency = e.urgency;
      out.urgencyConfirmed = true;
    }
    if (e.urgencyDelta) delta += e.urgencyDelta;
    if (e.ownerAgent) out.ownerAgent = e.ownerAgent;
    if (e.autonomy) out.autonomy = e.autonomy;
  }
  if (delta !== 0) {
    out.urgency = clampUrgency((out.urgency ?? 3) + delta);
    out.urgencyConfirmed = true;
  }
  return out;
}

/** Built-in rules that always run before the Rules DB (kept tiny on purpose). */
export function builtinDecision(item: Item): PartialDecision {
  const d: PartialDecision = { reasons: [], urgencyConfirmed: false };
  // Adapter presets are authoritative for category/urgency/owner when present.
  if (item.category) {
    d.category = item.category;
    d.reasons.push("preset");
  }
  if (item.urgency) {
    d.urgency = item.urgency;
    d.urgencyConfirmed = true;
  }
  if (item.ownerAgent && item.ownerAgent !== "router") d.ownerAgent = item.ownerAgent;
  if (item.category === "ignore") d.ignore = true;
  return d;
}
