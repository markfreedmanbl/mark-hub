import type { Autonomy, Category, Decision, Item, ItemContext, ItemKind, NewItem, OwnerAgent, ProposedAction, Rule, RunLogEntry, Source, Status, TaskRecord, Urgency } from "@/src/types/item";
import { ITEMS, RULES, RUNLOG, TASKS } from "./schema";
import { dateProp, dateStart, numberValue, plainText, relationIds, richText, selectName, urlValue } from "./client";

type Props = Record<string, unknown>;
type Page = { id: string; properties: Props; created_time?: string };

function parseJson<T>(s: string | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function pageToItem(page: Page): Item {
  const p = page.properties;
  return {
    id: page.id,
    title: plainText(p[ITEMS.title]),
    source: (selectName(p[ITEMS.source]) ?? "Slack") as Source,
    kind: (selectName(p[ITEMS.kind]) ?? "unknown") as ItemKind,
    externalId: plainText(p[ITEMS.externalId]),
    link: urlValue(p[ITEMS.link]),
    category: selectName(p[ITEMS.category]) as Category | undefined,
    urgency: numberValue(p[ITEMS.urgency]) as Urgency | undefined,
    status: (selectName(p[ITEMS.status]) ?? "new") as Status,
    ownerAgent: (selectName(p[ITEMS.ownerAgent]) ?? "router") as OwnerAgent,
    autonomy: (selectName(p[ITEMS.autonomy]) ?? "L1") as Autonomy,
    summary: plainText(p[ITEMS.summary]) || undefined,
    draft: plainText(p[ITEMS.draft]) || undefined,
    proposedAction: parseJson<ProposedAction | undefined>(plainText(p[ITEMS.proposedAction]) || undefined, undefined),
    decision: selectName(p[ITEMS.decision]) as Decision | undefined,
    decisionNote: plainText(p[ITEMS.decisionNote]) || undefined,
    created: dateStart(p[ITEMS.created]) ?? page.created_time ?? new Date().toISOString(),
    due: dateStart(p[ITEMS.due]),
    lastReminded: dateStart(p[ITEMS.lastReminded]),
    reminderCount: numberValue(p[ITEMS.reminderCount]) ?? 0,
    relatedIds: relationIds(p[ITEMS.related]),
    context: parseJson<ItemContext | undefined>(plainText(p[ITEMS.context]) || undefined, undefined),
  };
}

const sel = (name: string | undefined | null) => ({ select: name ? { name } : null });

export function newItemToProps(item: NewItem, created: string): Props {
  return {
    [ITEMS.title]: { title: richText(item.title.slice(0, 1900)) },
    [ITEMS.source]: sel(item.source),
    [ITEMS.kind]: sel(item.kind),
    [ITEMS.externalId]: { rich_text: richText(item.externalId) },
    [ITEMS.link]: { url: item.link ?? null },
    [ITEMS.category]: sel(item.category),
    [ITEMS.urgency]: { number: item.urgency ?? null },
    [ITEMS.status]: sel(item.status ?? "new"),
    [ITEMS.ownerAgent]: sel(item.ownerAgent ?? "router"),
    [ITEMS.autonomy]: sel(item.autonomy ?? "L1"),
    [ITEMS.summary]: { rich_text: richText(item.summary) },
    [ITEMS.draft]: { rich_text: richText(item.draft) },
    [ITEMS.proposedAction]: { rich_text: richText(item.proposedAction ? JSON.stringify(item.proposedAction) : undefined) },
    [ITEMS.created]: dateProp(created),
    [ITEMS.due]: dateProp(item.due),
    [ITEMS.reminderCount]: { number: 0 },
    [ITEMS.context]: { rich_text: richText(item.context ? JSON.stringify(item.context) : undefined) },
  };
}

export function itemPatchToProps(patch: Partial<Omit<Item, "id">>): Props {
  const out: Props = {};
  if (patch.title !== undefined) out[ITEMS.title] = { title: richText(patch.title.slice(0, 1900)) };
  if (patch.source !== undefined) out[ITEMS.source] = sel(patch.source);
  if (patch.kind !== undefined) out[ITEMS.kind] = sel(patch.kind);
  if (patch.externalId !== undefined) out[ITEMS.externalId] = { rich_text: richText(patch.externalId) };
  if (patch.link !== undefined) out[ITEMS.link] = { url: patch.link ?? null };
  if (patch.category !== undefined) out[ITEMS.category] = sel(patch.category);
  if (patch.urgency !== undefined) out[ITEMS.urgency] = { number: patch.urgency ?? null };
  if (patch.status !== undefined) out[ITEMS.status] = sel(patch.status);
  if (patch.ownerAgent !== undefined) out[ITEMS.ownerAgent] = sel(patch.ownerAgent);
  if (patch.autonomy !== undefined) out[ITEMS.autonomy] = sel(patch.autonomy);
  if (patch.summary !== undefined) out[ITEMS.summary] = { rich_text: richText(patch.summary) };
  if (patch.draft !== undefined) out[ITEMS.draft] = { rich_text: richText(patch.draft) };
  if (patch.proposedAction !== undefined)
    out[ITEMS.proposedAction] = { rich_text: richText(patch.proposedAction ? JSON.stringify(patch.proposedAction) : undefined) };
  if (patch.decision !== undefined) out[ITEMS.decision] = sel(patch.decision);
  if (patch.decisionNote !== undefined) out[ITEMS.decisionNote] = { rich_text: richText(patch.decisionNote) };
  if (patch.due !== undefined) out[ITEMS.due] = dateProp(patch.due);
  if (patch.lastReminded !== undefined) out[ITEMS.lastReminded] = dateProp(patch.lastReminded);
  if (patch.reminderCount !== undefined) out[ITEMS.reminderCount] = { number: patch.reminderCount };
  if (patch.relatedIds !== undefined) out[ITEMS.related] = { relation: patch.relatedIds.map((id) => ({ id })) };
  if (patch.context !== undefined) out[ITEMS.context] = { rich_text: richText(patch.context ? JSON.stringify(patch.context) : undefined) };
  return out;
}

export function pageToRule(page: Page): Rule {
  const p = page.properties;
  return {
    id: page.id,
    name: plainText(p[RULES.name]),
    condition: parseJson(plainText(p[RULES.condition]) || undefined, {}),
    effect: parseJson(plainText(p[RULES.effect]) || undefined, {}),
    status: (selectName(p[RULES.status]) ?? "Proposed") as Rule["status"],
    evidence: plainText(p[RULES.evidence]) || undefined,
    created: dateStart(p[RULES.created]) ?? page.created_time ?? new Date().toISOString(),
  };
}

export function ruleToProps(rule: Omit<Rule, "id" | "created">, created: string): Props {
  return {
    [RULES.name]: { title: richText(rule.name) },
    [RULES.condition]: { rich_text: richText(JSON.stringify(rule.condition)) },
    [RULES.effect]: { rich_text: richText(JSON.stringify(rule.effect)) },
    [RULES.status]: sel(rule.status),
    [RULES.evidence]: { rich_text: richText(rule.evidence) },
    [RULES.created]: dateProp(created),
  };
}

export function taskToProps(task: TaskRecord): Props {
  return {
    [TASKS.title]: { title: richText(task.title) },
    [TASKS.status]: sel(task.status),
    [TASKS.due]: dateProp(task.due),
    [TASKS.sourceItem]: { relation: task.sourceItemId ? [{ id: task.sourceItemId }] : [] },
    [TASKS.notes]: { rich_text: richText(task.notes) },
  };
}

export function pageToTask(page: Page): TaskRecord {
  const p = page.properties;
  return {
    id: page.id,
    title: plainText(p[TASKS.title]),
    status: (selectName(p[TASKS.status]) ?? "Todo") as TaskRecord["status"],
    due: dateStart(p[TASKS.due]),
    sourceItemId: relationIds(p[TASKS.sourceItem])[0],
    notes: plainText(p[TASKS.notes]) || undefined,
  };
}

export function runLogToProps(e: Omit<RunLogEntry, "id">): Props {
  return {
    [RUNLOG.runId]: { title: richText(e.runId) },
    [RUNLOG.agent]: sel(e.agent),
    [RUNLOG.item]: { relation: e.itemId ? [{ id: e.itemId }] : [] },
    [RUNLOG.started]: dateProp(e.started),
    [RUNLOG.finished]: dateProp(e.finished),
    [RUNLOG.outcome]: { rich_text: richText(e.outcome) },
    [RUNLOG.tokens]: { number: e.tokens ?? null },
    [RUNLOG.error]: { rich_text: richText(e.error) },
  };
}

export function pageToRunLog(page: Page): RunLogEntry {
  const p = page.properties;
  return {
    id: page.id,
    runId: plainText(p[RUNLOG.runId]),
    agent: selectName(p[RUNLOG.agent]) ?? "unknown",
    itemId: relationIds(p[RUNLOG.item])[0],
    started: dateStart(p[RUNLOG.started]) ?? page.created_time ?? "",
    finished: dateStart(p[RUNLOG.finished]),
    outcome: plainText(p[RUNLOG.outcome]),
    tokens: numberValue(p[RUNLOG.tokens]),
    error: plainText(p[RUNLOG.error]) || undefined,
  };
}
