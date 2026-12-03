/**
 * Domain types shared by every stage. These mirror the Notion Items DB
 * (src/notion/schema.ts) but are plain TypeScript so the pipeline never
 * depends on Notion property shapes.
 */

export const SOURCES = ["Slack", "Gmail", "Notion", "Calendar", "ClaudeCode", "Popper", "ClaudeAI"] as const;
export type Source = (typeof SOURCES)[number];

export const CATEGORIES = [
  "reply_needed",
  "decision",
  "fyi",
  "waiting_on_others",
  "agent_waiting",
  "ignore",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const STATUSES = [
  "new",
  "routed",
  "drafted",
  "awaiting_mark",
  "approved",
  "rejected",
  "done",
  "snoozed",
  "ignored",
] as const;
export type Status = (typeof STATUSES)[number];

export const OWNER_AGENTS = ["router", "drafter", "scheduler", "tasker", "reminder", "chaser", "none"] as const;
export type OwnerAgent = (typeof OWNER_AGENTS)[number];

export const AUTONOMY_LEVELS = ["L0", "L1", "L2"] as const;
export type Autonomy = (typeof AUTONOMY_LEVELS)[number];

export const DECISIONS = ["approved_unchanged", "edited", "rejected", "snoozed", "auto_resolved"] as const;
export type Decision = (typeof DECISIONS)[number];

export type Urgency = 1 | 2 | 3 | 4 | 5;

/** Item kinds give workers a finer hint than Source alone. */
export const ITEM_KINDS = [
  "slack_dm",
  "slack_mention",
  "slack_thread",
  "email",
  "notion_mention",
  "notion_comment",
  "notion_assignment",
  "calendar_invite",
  "calendar_conflict",
  "calendar_prep",
  "claude_session",
  "popper_run",
  "unknown",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** A proposed action. Stored as JSON in the Item's "Proposed Action" property. */
export type ProposedAction =
  | { kind: "slack_reply"; channel: string; threadTs?: string; text: string }
  | { kind: "gmail_send_draft"; draftId: string; threadId?: string }
  | { kind: "calendar_respond"; eventId: string; response: "accepted" | "declined" | "tentative" }
  | { kind: "calendar_propose"; eventId?: string; slots: string[] }
  | { kind: "slack_nudge"; channel: string; text: string }
  | { kind: "notion_task_create"; title: string; due?: string; notes?: string }
  | { kind: "notify_mark"; text: string }
  | { kind: "none" };

export type ActionKind = ProposedAction["kind"];

/** External actions: anything that leaves the system. Always need approval. */
export const EXTERNAL_ACTION_KINDS: ReadonlySet<ActionKind> = new Set<ActionKind>([
  "slack_reply",
  "gmail_send_draft",
  "calendar_respond",
  "calendar_propose",
  "slack_nudge",
]);

/** Internal actions: allowed without approval (hard rule 2). */
export const INTERNAL_ACTION_KINDS: ReadonlySet<ActionKind> = new Set<ActionKind>([
  "notion_task_create",
  "notify_mark",
  "none",
]);

export interface Item {
  id: string; // Notion page id
  title: string;
  source: Source;
  kind: ItemKind;
  externalId: string;
  link?: string;
  category?: Category;
  urgency?: Urgency;
  status: Status;
  ownerAgent: OwnerAgent;
  autonomy: Autonomy;
  summary?: string;
  draft?: string;
  proposedAction?: ProposedAction;
  decision?: Decision;
  decisionNote?: string;
  created: string; // ISO
  due?: string; // ISO
  lastReminded?: string; // ISO
  reminderCount: number;
  relatedIds: string[];
  /** Free-form source payload kept on the page body for the router/drafter. */
  context?: ItemContext;
}

export interface ItemContext {
  /** Who this is from (display name, email or Slack id). */
  from?: string;
  fromId?: string;
  /** Thread key used for linking related items. */
  threadKey?: string;
  /** Body text the LLM may read. Already trimmed by the adapter. */
  body?: string;
  /** Source-specific metadata (channel, threadId, event start, session cwd...). */
  meta?: Record<string, string | number | boolean | null | undefined>;
}

export type NewItem = Omit<Item, "id" | "created" | "reminderCount" | "relatedIds" | "status" | "ownerAgent" | "autonomy"> &
  Partial<Pick<Item, "status" | "ownerAgent" | "autonomy" | "due" | "created">>;

export interface Rule {
  id: string;
  name: string;
  condition: RuleCondition;
  effect: RuleEffect;
  status: "Proposed" | "Active" | "Disabled";
  evidence?: string;
  created: string;
}

/** All matchers are AND-ed. Strings are matched case-insensitively as substrings unless they look like a regex (/.../). */
export interface RuleCondition {
  source?: Source | Source[];
  kind?: ItemKind | ItemKind[];
  from?: string | string[];
  titleContains?: string | string[];
  bodyContains?: string | string[];
  channel?: string | string[];
}

export interface RuleEffect {
  category?: Category;
  urgency?: Urgency;
  urgencyDelta?: number;
  ownerAgent?: OwnerAgent;
  autonomy?: Autonomy;
  ignore?: boolean;
  /** Human-readable reason shown to Mark in the summary suffix. */
  note?: string;
}

export interface RunLogEntry {
  id?: string;
  runId: string;
  agent: string;
  itemId?: string;
  started: string;
  finished?: string;
  outcome: string;
  tokens?: number;
  error?: string;
}

export interface TaskRecord {
  id?: string;
  title: string;
  status: "Todo" | "Doing" | "Done";
  due?: string;
  sourceItemId?: string;
  notes?: string;
}
