/**
 * Notion schemas for the four Mark Hub databases. `scripts/setup-notion.ts`
 * creates them from these definitions; the repositories read/write by the
 * property names below, so renaming here is the only place to change.
 *
 * Deviation from the spec (see DECISIONS.md #22): Items has two extra
 * properties, "Kind" (select) and "Context" (rich text JSON), so adapters can
 * hand the router a thread/body without the router re-fetching the source.
 */
import {
  AUTONOMY_LEVELS,
  CATEGORIES,
  DECISIONS,
  ITEM_KINDS,
  OWNER_AGENTS,
  SOURCES,
  STATUSES,
} from "@/src/types/item";

export const ITEMS = {
  title: "Title",
  source: "Source",
  kind: "Kind",
  externalId: "External ID",
  link: "Link",
  category: "Category",
  urgency: "Urgency",
  status: "Status",
  ownerAgent: "Owner Agent",
  autonomy: "Autonomy",
  summary: "Summary",
  draft: "Draft",
  proposedAction: "Proposed Action",
  decision: "Decision",
  decisionNote: "Decision Note",
  created: "Created",
  due: "Due",
  lastReminded: "Last Reminded",
  reminderCount: "Reminder Count",
  related: "Related",
  context: "Context",
} as const;

export const RULES = {
  name: "Name",
  condition: "Condition",
  effect: "Effect",
  status: "Status",
  evidence: "Evidence",
  created: "Created",
} as const;

export const TASKS = {
  title: "Title",
  status: "Status",
  due: "Due",
  sourceItem: "Source Item",
  notes: "Notes",
} as const;

export const RUNLOG = {
  runId: "Run ID",
  agent: "Agent",
  item: "Item",
  started: "Started",
  finished: "Finished",
  outcome: "Outcome",
  tokens: "Tokens",
  error: "Error",
} as const;

const opts = (names: readonly string[]) => ({ options: names.map((name) => ({ name })) });

// Property configuration objects in the shape the Notion API expects for
// `databases.create({ initial_data_source: { properties } })`.
export function itemsProperties(): Record<string, object> {
  return {
    [ITEMS.title]: { title: {} },
    [ITEMS.source]: { select: opts(SOURCES) },
    [ITEMS.kind]: { select: opts(ITEM_KINDS) },
    [ITEMS.externalId]: { rich_text: {} },
    [ITEMS.link]: { url: {} },
    [ITEMS.category]: { select: opts(CATEGORIES) },
    [ITEMS.urgency]: { number: { format: "number" } },
    [ITEMS.status]: { select: opts(STATUSES) },
    [ITEMS.ownerAgent]: { select: opts(OWNER_AGENTS) },
    [ITEMS.autonomy]: { select: opts(AUTONOMY_LEVELS) },
    [ITEMS.summary]: { rich_text: {} },
    [ITEMS.draft]: { rich_text: {} },
    [ITEMS.proposedAction]: { rich_text: {} },
    [ITEMS.decision]: { select: opts(DECISIONS) },
    [ITEMS.decisionNote]: { rich_text: {} },
    [ITEMS.created]: { date: {} },
    [ITEMS.due]: { date: {} },
    [ITEMS.lastReminded]: { date: {} },
    [ITEMS.reminderCount]: { number: { format: "number" } },
    [ITEMS.context]: { rich_text: {} },
    // "Related" (self relation) is added after creation because it needs the data source id.
  };
}

export function rulesProperties(): Record<string, object> {
  return {
    [RULES.name]: { title: {} },
    [RULES.condition]: { rich_text: {} },
    [RULES.effect]: { rich_text: {} },
    [RULES.status]: { select: opts(["Proposed", "Active", "Disabled"]) },
    [RULES.evidence]: { rich_text: {} },
    [RULES.created]: { date: {} },
  };
}

export function tasksProperties(itemsDataSourceId: string): Record<string, object> {
  return {
    [TASKS.title]: { title: {} },
    [TASKS.status]: { select: opts(["Todo", "Doing", "Done"]) },
    [TASKS.due]: { date: {} },
    [TASKS.sourceItem]: { relation: { data_source_id: itemsDataSourceId, single_property: {} } },
    [TASKS.notes]: { rich_text: {} },
  };
}

export function runLogProperties(itemsDataSourceId: string): Record<string, object> {
  return {
    [RUNLOG.runId]: { title: {} },
    [RUNLOG.agent]: { select: {} },
    [RUNLOG.item]: { relation: { data_source_id: itemsDataSourceId, single_property: {} } },
    [RUNLOG.started]: { date: {} },
    [RUNLOG.finished]: { date: {} },
    [RUNLOG.outcome]: { rich_text: {} },
    [RUNLOG.tokens]: { number: { format: "number" } },
    [RUNLOG.error]: { rich_text: {} },
  };
}
