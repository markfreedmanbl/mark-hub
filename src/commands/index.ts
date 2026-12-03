import { approveItem, markDone, rejectItem, snoozeItem } from "@/src/actions/approvals";
import type { ApprovalVia } from "@/src/actions/guard";
import { models } from "@/src/config/models";
import { llm } from "@/src/lib/llm";
import { getStore } from "@/src/notion";
import { getSystemValue } from "@/src/notion/runlog";
import { describeItem } from "@/src/router/llm";
import { allowedActionsFor } from "@/src/workers/registry";
import type { Item } from "@/src/types/item";
import { parseCommands } from "./parser";
import type { Command, Ref } from "./types";

export { parseCommands, parseGrammar } from "./parser";
export type { Command, Ref, ParsedCommands } from "./types";

export interface CommandResult {
  command: Command;
  ok: boolean;
  message: string;
  itemId?: string;
  /** External actions from voice need an explicit second confirmation. */
  needsConfirm?: boolean;
}

export interface CommandContext {
  via: ApprovalVia;
  /** Digest numbering; defaults to the last digest sent. */
  order?: string[];
  /** For voice: true once Mark has said/tapped "confirm" for this batch. */
  confirmed?: boolean;
  now?: Date;
}

export async function resolveRef(ref: Ref, order: string[]): Promise<Item | undefined> {
  const store = getStore();
  if (ref.kind === "id") return store.items.get(ref.id);
  const id = order[ref.n - 1];
  return id ? store.items.get(id) : undefined;
}

export async function lastDigestOrder(): Promise<string[]> {
  const v = await getSystemValue("digest.lastOrder");
  return v ? v.split(",").filter(Boolean) : [];
}

/**
 * Validate a command against the item's allowed actions. Approve on an item
 * whose proposed action the owner worker may not take is rejected here.
 */
export function validateCommand(cmd: Command, item: Item | undefined): string | undefined {
  if (cmd.verb === "list" || cmd.verb === "help") return undefined;
  if (!item) return "No such item.";
  if (cmd.verb === "approve") {
    const action = item.proposedAction ?? { kind: "none" as const };
    if (!allowedActionsFor(item).has(action.kind)) return `Action ${action.kind} is not allowed for this item.`;
    if (item.status !== "awaiting_mark" && item.status !== "snoozed" && item.status !== "drafted") return `Item is ${item.status}; nothing to approve.`;
  }
  if (cmd.verb === "draft" && !(item.source === "Slack" || item.source === "Gmail")) return "Only Slack and Gmail items can be redrafted.";
  return undefined;
}

export const HELP = `Commands: approve N · reject N (reason) · snooze N till 3pm | tomorrow · done N · draft reply to N saying … · open N · list drafts|needs me|agents · help`;

/** Parse, validate and run. Used by Slack text, the hub and voice. */
export async function runCommandText(text: string, ctx: CommandContext): Promise<{ results: CommandResult[]; via: "grammar" | "llm"; unparsed?: string }> {
  const parsed = await parseCommands(text);
  const order = ctx.order ?? (await lastDigestOrder());
  const results: CommandResult[] = [];
  for (const cmd of parsed.commands) results.push(await runCommand(cmd, order, ctx));
  return { results, via: parsed.via, unparsed: parsed.unparsed };
}

export async function runCommand(cmd: Command, order: string[], ctx: CommandContext): Promise<CommandResult> {
  const now = ctx.now ?? new Date();
  if (cmd.verb === "help") return { command: cmd, ok: true, message: HELP };
  if (cmd.verb === "list") {
    const items = await getStore().items.query({ status: "awaiting_mark", limit: 20 });
    const view = (cmd.view ?? "").toLowerCase();
    const filtered = items.filter((i) => (view.includes("draft") ? !!i.draft : view.includes("agent") ? i.category === "agent_waiting" : view.includes("fyi") ? i.category === "fyi" : i.category !== "fyi"));
    return { command: cmd, ok: true, message: filtered.length ? filtered.map((i, n) => `${n + 1}. ${i.summary ?? i.title}`).join("\n") : "Nothing waiting." };
  }
  const item = await resolveRef(cmd.ref, order);
  const invalid = validateCommand(cmd, item);
  if (invalid || !item) return { command: cmd, ok: false, message: invalid ?? "No such item." };

  switch (cmd.verb) {
    case "approve": {
      const external = item.proposedAction && item.proposedAction.kind !== "none" && item.proposedAction.kind !== "notify_mark" && item.proposedAction.kind !== "notion_task_create";
      if (ctx.via === "voice" && external && !ctx.confirmed) {
        return { command: cmd, ok: false, needsConfirm: true, itemId: item.id, message: `Say "confirm" to ${item.proposedAction!.kind.replace(/_/g, " ")} for: ${item.summary ?? item.title}` };
      }
      const r = await approveItem(item.id, ctx.via, undefined, now);
      return { command: cmd, ok: r.ok, itemId: item.id, message: r.message };
    }
    case "reject": {
      const r = await rejectItem(item.id, cmd.note);
      return { command: cmd, ok: r.ok, itemId: item.id, message: r.message };
    }
    case "snooze": {
      const r = await snoozeItem(item.id, cmd.until, now);
      return { command: cmd, ok: r.ok, itemId: item.id, message: r.message };
    }
    case "done": {
      const r = await markDone(item.id);
      return { command: cmd, ok: r.ok, itemId: item.id, message: r.message };
    }
    case "open":
      return { command: cmd, ok: true, itemId: item.id, message: item.link ?? `No link; see the hub.` };
    case "draft": {
      const { text } = await llm().text({
        model: models.draft(),
        system: "You rewrite a reply on behalf of Mark Freedman. Warm, direct, brief, British English, no em dashes. Return only the reply text.",
        prompt: `${describeItem(item)}\n\nCurrent draft:\n${item.draft ?? "(none)"}\n\nMark's instruction: ${cmd.instruction}`,
      });
      const draft = text.trim();
      const action = item.proposedAction && (item.proposedAction.kind === "slack_reply" || item.proposedAction.kind === "slack_nudge") ? { ...item.proposedAction, text: draft } : item.proposedAction;
      await getStore().items.update(item.id, { draft, proposedAction: action, status: "awaiting_mark" });
      return { command: cmd, ok: true, itemId: item.id, message: `New draft:\n> ${draft.slice(0, 600)}` };
    }
  }
}
