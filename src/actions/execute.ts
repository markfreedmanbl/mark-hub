import { getCalendarApi } from "@/src/google/calendar";
import { getGmailApi } from "@/src/google/gmail";
import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { countMarkers, recordMarker } from "@/src/notion/runlog";
import { getMarkMessenger, slackUser } from "@/src/slack/client";
import type { Item, ProposedAction } from "@/src/types/item";
import { allowedActionsFor } from "@/src/workers/registry";
import { actionHash, assertAllowed, type Approval } from "./guard";

/** Side-effect executors. Swappable so tests can assert what would have been sent. */
export interface Executors {
  slackPost(channel: string, text: string, threadTs?: string): Promise<void>;
  gmailSendDraft(draftId: string): Promise<void>;
  calendarRespond(eventId: string, response: "accepted" | "declined" | "tentative"): Promise<void>;
  notifyMark(text: string): Promise<void>;
}

const realExecutors: Executors = {
  async slackPost(channel, text, threadTs) {
    // Replies go out as Mark (user token, chat:write). If the token lacks the
    // scope this throws and the approval flow reports it back to Mark.
    const client = slackUser();
    if (!client) throw new Error("SLACK_USER_TOKEN not configured; cannot post as Mark");
    await client.chat.postMessage({ channel, text, thread_ts: threadTs, as_user: true });
  },
  async gmailSendDraft(draftId) {
    await getGmailApi().sendDraft(draftId);
  },
  async calendarRespond(eventId, response) {
    await getCalendarApi().respond(eventId, response);
  },
  async notifyMark(text) {
    await getMarkMessenger().dm([{ type: "section", text: { type: "mrkdwn", text } }], text);
  },
};

let executors: Executors = realExecutors;
export function setExecutors(e: Executors | undefined): void {
  executors = e ?? realExecutors;
}

const CONSUMED_AGENT = "guard";

/**
 * The only function that performs side effects outside Mark Hub's own data.
 * Order: guard → execute → record consumption. Never call executors directly.
 */
export async function executeAction(item: Item, action: ProposedAction, approval: Approval | undefined, now: Date = new Date()): Promise<void> {
  const hash = actionHash(item.id, action);
  const consumed = (await countMarkers(CONSUMED_AGENT, `consumed:${hash}`, new Date(now.getTime() - 48 * 3600_000))) > 0;
  assertAllowed(item.id, action, approval, { now, consumedHashes: consumed ? new Set([hash]) : undefined, allowedKinds: allowedActionsFor(item) });

  switch (action.kind) {
    case "slack_reply":
    case "slack_nudge":
      await executors.slackPost(action.channel, action.text, "threadTs" in action ? action.threadTs : undefined);
      break;
    case "gmail_send_draft":
      await executors.gmailSendDraft(action.draftId);
      break;
    case "calendar_respond":
      await executors.calendarRespond(action.eventId, action.response);
      break;
    case "calendar_propose":
      // Proposing slots is delivered as a message Mark sends himself for now (Phase 4 TODO: draft the email).
      await executors.notifyMark(`Proposed slots for ${action.eventId ?? "the meeting"}: ${action.slots.join(", ")}`);
      break;
    case "notion_task_create":
      await getStore().tasks.create({ title: action.title, status: "Todo", due: action.due, sourceItemId: item.id, notes: action.notes });
      break;
    case "notify_mark":
      await executors.notifyMark(action.text);
      break;
    case "none":
      break;
  }
  if (approval) await recordMarker(CONSUMED_AGENT, `consumed:${hash}`, { itemId: item.id, at: now });
  log.info("action executed", { itemId: item.id, kind: action.kind, approved: !!approval, via: approval?.via });
}
