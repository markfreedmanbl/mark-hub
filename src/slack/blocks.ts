import { env } from "@/src/config/env";
import { truncate } from "@/src/lib/time";
import type { Item } from "@/src/types/item";

/** Button action ids are `<verb>:<itemId>`; the interactions route parses them. */
export type ButtonVerb = "approve" | "edit" | "reject" | "snooze1h" | "snoozeTomorrow" | "open" | "done";

const urgencyEmoji = (u: number | undefined) => (u === 5 ? "🔴" : u === 4 ? "🟠" : u === 3 ? "🟡" : "⚪");

export function hubUrl(path = ""): string {
  return `${env().APP_URL.replace(/\/$/, "")}${path}`;
}

export function itemLine(item: Item, index?: number): string {
  const n = index !== undefined ? `*${index}.* ` : "";
  const src = item.source === "ClaudeCode" ? "Claude Code" : item.source;
  const summary = item.summary ?? item.title;
  return `${n}${urgencyEmoji(item.urgency)} *${src}* · ${truncate(summary, 200)}`;
}

export function actionButtons(item: Item): object {
  const elements: object[] = [];
  const hasAction = item.proposedAction && item.proposedAction.kind !== "none" && item.proposedAction.kind !== "notify_mark";
  if (hasAction) {
    elements.push({ type: "button", text: { type: "plain_text", text: "Approve" }, style: "primary", action_id: `approve:${item.id}`, value: item.id, confirm: {
      title: { type: "plain_text", text: "Send it?" },
      text: { type: "mrkdwn", text: `This will perform *${item.proposedAction!.kind.replace(/_/g, " ")}* outside Mark Hub.` },
      confirm: { type: "plain_text", text: "Yes, send" },
      deny: { type: "plain_text", text: "Cancel" },
    } });
    if (item.draft) elements.push({ type: "button", text: { type: "plain_text", text: "Edit" }, action_id: `edit:${item.id}`, value: item.id });
    elements.push({ type: "button", text: { type: "plain_text", text: "Reject" }, style: "danger", action_id: `reject:${item.id}`, value: item.id });
  } else {
    elements.push({ type: "button", text: { type: "plain_text", text: "Done" }, style: "primary", action_id: `done:${item.id}`, value: item.id });
  }
  elements.push({ type: "button", text: { type: "plain_text", text: "Snooze 1h" }, action_id: `snooze1h:${item.id}`, value: item.id });
  elements.push({ type: "button", text: { type: "plain_text", text: "Snooze tomorrow" }, action_id: `snoozeTomorrow:${item.id}`, value: item.id });
  if (item.link) elements.push({ type: "button", text: { type: "plain_text", text: "Open" }, action_id: `open:${item.id}`, url: item.link, value: item.id });
  return { type: "actions", block_id: `actions:${item.id}`, elements };
}

/** A single item card: used for real-time pings and reminders. */
export function itemBlocks(item: Item, opts: { heading?: string; index?: number } = {}): object[] {
  const blocks: object[] = [];
  if (opts.heading) blocks.push({ type: "section", text: { type: "mrkdwn", text: opts.heading } });
  blocks.push({ type: "section", text: { type: "mrkdwn", text: itemLine(item, opts.index) } });
  if (item.draft) blocks.push({ type: "section", text: { type: "mrkdwn", text: `> ${truncate(item.draft.replace(/\n/g, "\n> "), 1500)}` } });
  const ctx: string[] = [];
  if (item.context?.from) ctx.push(`from ${item.context.from}`);
  if (item.due) ctx.push(`due ${item.due.slice(0, 16).replace("T", " ")}`);
  ctx.push(`<${hubUrl(`/items/${item.id}`)}|hub>`);
  blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: ctx.join(" · ") }] });
  blocks.push(actionButtons(item));
  return blocks;
}

export interface DigestSections {
  decisions: Item[];
  waitingAgents: Item[];
  drafts: Item[];
  hubOnlyCount: number;
}

/**
 * Digest: one numbered list across sections so Mark can reply
 * "approve 2, reject 4". Returns blocks, fallback text and the number → item map.
 */
export function digestBlocks(slotLabel: string, sections: DigestSections, now: Date): { blocks: object[]; text: string; order: Item[] } {
  const order: Item[] = [];
  const blocks: object[] = [{ type: "header", text: { type: "plain_text", text: `Mark Hub digest · ${slotLabel}` } }];
  const lines: string[] = [];
  const push = (title: string, items: Item[]) => {
    if (!items.length) return;
    blocks.push({ type: "section", text: { type: "mrkdwn", text: `*${title}*` } });
    for (const it of items) {
      order.push(it);
      const n = order.length;
      lines.push(`${n}. ${it.summary ?? it.title}`);
      blocks.push({ type: "section", text: { type: "mrkdwn", text: itemLine(it, n) + (it.draft ? `\n> ${truncate(it.draft.replace(/\n/g, " "), 300)}` : "") } });
      blocks.push(actionButtons(it));
    }
  };
  push("Decisions", sections.decisions);
  push("Agents waiting on you", sections.waitingAgents);
  push("Drafts ready", sections.drafts);
  if (!order.length) blocks.push({ type: "section", text: { type: "mrkdwn", text: "Nothing needs you right now." } });
  const footer = [`${sections.hubOnlyCount} FYI item${sections.hubOnlyCount === 1 ? "" : "s"} in the <${hubUrl("/inbox/fyi")}|hub>`, `Reply e.g. "approve 2, reject 4, snooze 5 till 3pm"`, now.toISOString().slice(0, 16)];
  blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: footer.join(" · ") }] });
  // Slack caps a message at 50 blocks; the hub has the full list.
  const capped = blocks.length > 50 ? [...blocks.slice(0, 48), { type: "context", elements: [{ type: "mrkdwn", text: `…and more in the <${hubUrl("/inbox")}|hub>` }] }] : blocks;
  return { blocks: capped, text: `Digest ${slotLabel}:\n${lines.join("\n") || "Nothing needs you right now."}`, order };
}

export function editModal(item: Item): object {
  return {
    type: "modal",
    callback_id: `edit_submit:${item.id}`,
    private_metadata: item.id,
    title: { type: "plain_text", text: "Edit draft" },
    submit: { type: "plain_text", text: "Approve and send" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: truncate(item.summary ?? item.title, 300) } },
      { type: "input", block_id: "draft", label: { type: "plain_text", text: "Reply" }, element: { type: "plain_text_input", action_id: "text", multiline: true, initial_value: item.draft ?? "" } },
    ],
  };
}
