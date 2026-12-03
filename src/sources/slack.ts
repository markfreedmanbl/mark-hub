import { env } from "@/src/config/env";
import { thresholds } from "@/src/config/thresholds";
import { log } from "@/src/lib/logger";
import { minutesBetween, truncate } from "@/src/lib/time";
import { slackUser } from "@/src/slack/client";
import type { Item } from "@/src/types/item";
import type { RawEvent, SourceAdapter } from "./types";

/** Subset of Slack event payload fields we read. */
interface SlackMessageEvent {
  type: string;
  subtype?: string;
  user?: string;
  bot_id?: string;
  text?: string;
  ts: string;
  thread_ts?: string;
  channel: string;
  channel_type?: string; // im | mpim | channel | group
  team?: string;
}

interface SlackEnvelope {
  type: string;
  team_id?: string;
  event?: SlackMessageEvent;
}

function mentionsMark(text: string | undefined, markId: string): boolean {
  return !!text && text.includes(`<@${markId}>`);
}

function link(channel: string, ts: string): string {
  return `slack://channel?id=${channel}&message=${ts}`;
}

/** Pure: Slack Events API envelope → events. Exported for tests. */
export function normaliseSlackEnvelope(envelope: SlackEnvelope, markId: string, now = new Date()): RawEvent[] {
  const ev = envelope.event;
  if (!ev) return [];
  if (ev.type !== "message" && ev.type !== "app_mention") return [];
  if (ev.subtype && ev.subtype !== "thread_broadcast") return []; // edits, joins, bot messages...
  if (ev.bot_id) return [];
  const threadKey = `slack:${ev.channel}:${ev.thread_ts ?? ev.ts}`;
  const occurredAt = new Date(Number(ev.ts) * 1000 || now.getTime()).toISOString();

  // Mark replied → whatever was waiting in that DM/thread is resolved.
  if (ev.user === markId) {
    return [{
      source: "Slack",
      kind: ev.channel_type === "im" ? "slack_dm" : "slack_thread",
      externalId: `${ev.channel}:${ev.ts}`,
      title: "Mark replied",
      context: { threadKey, fromId: markId },
      occurredAt,
      resolve: true,
    }];
  }

  const isDm = ev.channel_type === "im";
  const isMention = ev.type === "app_mention" || mentionsMark(ev.text, markId);
  const inThread = !!ev.thread_ts && ev.thread_ts !== ev.ts;
  if (!isDm && !isMention && !inThread) return [];
  // In-thread messages that neither mention Mark nor are DMs are only relevant
  // when Mark is in the thread; the poll path checks that. Events API alone
  // cannot tell, so we only accept them when the bot was explicitly mentioned.
  if (!isDm && !isMention) return [];

  const kind = isDm ? "slack_dm" : inThread ? "slack_thread" : "slack_mention";
  const text = ev.text ?? "";
  return [{
    source: "Slack",
    kind,
    externalId: `${ev.channel}:${ev.ts}`,
    title: `${isDm ? "DM" : "Mention"} from <@${ev.user ?? "unknown"}>: ${truncate(text.replace(/\s+/g, " "), 80)}`,
    link: link(ev.channel, ev.ts),
    context: {
      from: ev.user,
      fromId: ev.user,
      threadKey,
      body: text.slice(0, 4000),
      meta: { channel: ev.channel, ts: ev.ts, threadTs: ev.thread_ts ?? null, channelType: ev.channel_type ?? null },
    },
    occurredAt,
  }];
}

export const slackAdapter: SourceAdapter = {
  name: "Slack",
  enabled: () => !!env().SLACK_BOT_TOKEN && !!env().MARK_SLACK_USER_ID,

  async normalise(raw) {
    return normaliseSlackEnvelope(raw as SlackEnvelope, env().MARK_SLACK_USER_ID ?? "");
  },

  /**
   * User-token fallback: Mark's DMs where the last message is not his and is
   * older than the threshold; mentions found via search.messages.
   */
  async poll(now) {
    const client = slackUser();
    const markId = env().MARK_SLACK_USER_ID;
    if (!client || !markId) return [];
    const events: RawEvent[] = [];
    try {
      const ims = await client.conversations.list({ types: "im", limit: 200, exclude_archived: true });
      for (const im of ims.channels ?? []) {
        if (!im.id || im.is_user_deleted) continue;
        const hist = await client.conversations.history({ channel: im.id, limit: 1 });
        const last = hist.messages?.[0];
        if (!last || !last.ts || last.user === markId || last.bot_id || last.subtype) continue;
        const ageMin = minutesBetween(new Date(Number(last.ts) * 1000), now);
        if (ageMin < thresholds.slackUnansweredMinutes) continue;
        if (ageMin > 60 * 24 * 7) continue; // ignore stale history
        events.push({
          source: "Slack",
          kind: "slack_dm",
          externalId: `${im.id}:${last.ts}`,
          title: `Unanswered DM from <@${last.user}>: ${truncate((last.text ?? "").replace(/\s+/g, " "), 80)}`,
          link: link(im.id, last.ts),
          context: {
            from: last.user,
            fromId: last.user,
            threadKey: `slack:${im.id}:${last.thread_ts ?? last.ts}`,
            body: (last.text ?? "").slice(0, 4000),
            meta: { channel: im.id, ts: last.ts, channelType: "im", waitingMinutes: Math.round(ageMin) },
          },
          occurredAt: new Date(Number(last.ts) * 1000).toISOString(),
        });
      }
    } catch (e) {
      log.warn("slack poll: DM scan failed", { error: String(e) });
    }
    try {
      const res = await client.search.messages({ query: `<@${markId}> -from:<@${markId}>`, sort: "timestamp", sort_dir: "desc", count: 50 });
      for (const m of res.messages?.matches ?? []) {
        if (!m.ts || !m.channel?.id || m.user === markId) continue;
        const ageMin = minutesBetween(new Date(Number(m.ts) * 1000), now);
        if (ageMin < thresholds.slackUnansweredMinutes || ageMin > 60 * 24 * 7) continue;
        events.push({
          source: "Slack",
          kind: "slack_mention",
          externalId: `${m.channel.id}:${m.ts}`,
          title: `Mention by <@${m.user}> in #${m.channel.name ?? m.channel.id}: ${truncate((m.text ?? "").replace(/\s+/g, " "), 80)}`,
          link: m.permalink ?? link(m.channel.id, m.ts),
          context: {
            from: m.username ?? m.user,
            fromId: m.user,
            threadKey: `slack:${m.channel.id}:${m.ts}`,
            body: (m.text ?? "").slice(0, 4000),
            meta: { channel: m.channel.id, ts: m.ts, channelType: "channel", waitingMinutes: Math.round(ageMin) },
          },
          occurredAt: new Date(Number(m.ts) * 1000).toISOString(),
        });
      }
    } catch (e) {
      log.warn("slack poll: mention search failed", { error: String(e) });
    }
    return events;
  },

  /** Resolved when Mark has posted in the DM/thread after the item was created. */
  async isResolved(item, _now) {
    const client = slackUser();
    const markId = env().MARK_SLACK_USER_ID;
    const channel = item.context?.meta?.channel as string | undefined;
    const ts = item.context?.meta?.ts as string | undefined;
    if (!client || !markId || !channel || !ts) return false;
    try {
      const since = (Date.parse(item.created) / 1000).toFixed(6);
      const isDm = item.context?.meta?.channelType === "im";
      const msgs = isDm
        ? (await client.conversations.history({ channel, oldest: since, limit: 50 })).messages
        : (await client.conversations.replies({ channel, ts: (item.context?.meta?.threadTs as string) || ts, oldest: since, limit: 50 })).messages;
      return (msgs ?? []).some((m) => m.user === markId && m.ts && m.ts > ts);
    } catch (e) {
      log.warn("slack isResolved failed", { itemId: item.id, error: String(e) });
      return false;
    }
  },
};
