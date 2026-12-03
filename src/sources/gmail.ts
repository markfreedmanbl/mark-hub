import { thresholds } from "@/src/config/thresholds";
import { todayWindowEnd } from "@/src/config/window";
import { getGmailApi, header, parseAddress, type GmailMessage } from "@/src/google/gmail";
import { googleConfigured, markEmail } from "@/src/google/auth";
import { log } from "@/src/lib/logger";
import { truncate } from "@/src/lib/time";
import { getSystemValue, setSystemValue } from "@/src/notion/runlog";
import type { RawEvent, SourceAdapter } from "./types";

const HISTORY_KEY = "gmail.historyId";

/** Deterministic newsletter/notification filter. Exported for tests. */
export function classifyEmailNoise(m: GmailMessage): { noise: boolean; reason?: string } {
  const from = parseAddress(header(m, "From"));
  const email = from.email ?? "";
  const labels = new Set(m.labelIds);
  if (labels.has("CATEGORY_PROMOTIONS") || labels.has("CATEGORY_SOCIAL") || labels.has("CATEGORY_FORUMS")) return { noise: true, reason: "gmail category" };
  if (labels.has("CATEGORY_UPDATES") && !labels.has("IMPORTANT")) return { noise: true, reason: "gmail updates" };
  if (header(m, "List-Unsubscribe")) return { noise: true, reason: "list-unsubscribe header" };
  if ((header(m, "Precedence") ?? "").match(/bulk|list|junk/i)) return { noise: true, reason: "bulk precedence" };
  if (header(m, "Auto-Submitted") && header(m, "Auto-Submitted") !== "no") return { noise: true, reason: "auto-submitted" };
  if (/^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|newsletter|news|digest|alerts?|updates?|info|marketing|hello|team)@/i.test(email)) return { noise: true, reason: "sender pattern" };
  if (thresholds.ignoredSenders.some((s) => email.includes(s.toLowerCase()))) return { noise: true, reason: "ignored sender" };
  return { noise: false };
}

/** Pure: Gmail message → event. Exported for tests. */
export function emailToEvent(m: GmailMessage, now: Date): RawEvent | undefined {
  const me = markEmail();
  const from = parseAddress(header(m, "From"));
  if (me && from.email === me) return undefined; // Mark's own sent mail (threads.get can include it)
  const subject = header(m, "Subject") ?? "(no subject)";
  const occurredAt = new Date(Number(m.internalDate) || now.getTime()).toISOString();
  const noise = classifyEmailNoise(m);
  const link = `https://mail.google.com/mail/u/0/#inbox/${m.threadId}`;
  const base: RawEvent = {
    source: "Gmail",
    kind: "email",
    externalId: m.id,
    title: `Email from ${from.name ?? from.email ?? "unknown"}: ${truncate(subject, 80)}`,
    link,
    context: {
      from: from.name ? `${from.name} <${from.email}>` : from.email,
      fromId: from.email,
      threadKey: `gmail:${m.threadId}`,
      body: `Subject: ${subject}\nTo: ${header(m, "To") ?? ""}\nCc: ${header(m, "Cc") ?? ""}\n\n${m.snippet}`.slice(0, 4000),
      meta: { threadId: m.threadId, messageId: header(m, "Message-ID") ?? null, references: header(m, "References") ?? null, subject, to: header(m, "To") ?? null, replyTo: header(m, "Reply-To") ?? null },
    },
    occurredAt,
  };
  if (noise.noise) {
    return { ...base, preset: { category: "ignore", urgency: 1, ownerAgent: "none", autonomy: "L0", status: "ignored", summary: `Ignored: ${noise.reason}` } };
  }
  return thresholds.emailReplySameDay ? { ...base, preset: { due: todayWindowEnd(now).toISOString() } } : base;
}

async function fetchEvents(ids: string[], now: Date): Promise<RawEvent[]> {
  const api = getGmailApi();
  const out: RawEvent[] = [];
  for (const id of ids.slice(0, 100)) {
    const m = await api.getMessage(id);
    if (!m) continue;
    if (!m.labelIds.includes("INBOX")) continue;
    const ev = emailToEvent(m, now);
    if (ev) out.push(ev);
  }
  return out;
}

export const gmailAdapter: SourceAdapter = {
  name: "Gmail",
  enabled: () => googleConfigured(),

  /** Pub/Sub push body: { message: { data: base64({emailAddress, historyId}) } } */
  async normalise(raw) {
    const body = raw as { message?: { data?: string } };
    const data = body.message?.data;
    if (!data) return [];
    const parsed = JSON.parse(Buffer.from(data, "base64").toString("utf8")) as { historyId?: number | string };
    const incoming = String(parsed.historyId ?? "");
    const last = await getSystemValue(HISTORY_KEY);
    if (!last) {
      // First notification after a fresh watch: nothing to diff against yet.
      if (incoming) await setSystemValue(HISTORY_KEY, incoming);
      return [];
    }
    const { messageIds, latestHistoryId } = await getGmailApi().listHistory(last);
    if (latestHistoryId && latestHistoryId !== last) await setSystemValue(HISTORY_KEY, latestHistoryId);
    else if (incoming && incoming > last) await setSystemValue(HISTORY_KEY, incoming);
    return fetchEvents(messageIds, new Date());
  },

  /** Fallback: scan the inbox for the last day. Dedupe makes this idempotent. */
  async poll(now) {
    const ids = await getGmailApi().listMessages("in:inbox newer_than:1d -category:promotions -category:social -category:forums", 50);
    return fetchEvents(ids, now);
  },

  /** Resolved when Mark has sent a message in the thread after the item was created. */
  async isResolved(item) {
    const threadId = item.context?.meta?.threadId as string | undefined;
    const me = markEmail();
    if (!threadId || !me) return false;
    try {
      const msgs = await getGmailApi().getThreadMessages(threadId);
      const created = Date.parse(item.created);
      return msgs.some((m) => parseAddress(header(m, "From")).email === me && Number(m.internalDate) > created);
    } catch (e) {
      log.warn("gmail isResolved failed", { itemId: item.id, error: String(e) });
      return false;
    }
  },
};

/** Called by the daily cron: renew users.watch (expires after 7 days) and reset the history cursor. */
export async function renewGmailWatch(topicName: string): Promise<{ historyId: string; expiration?: string }> {
  const res = await getGmailApi().watch(topicName);
  const last = await getSystemValue(HISTORY_KEY);
  if (!last && res.historyId) await setSystemValue(HISTORY_KEY, res.historyId);
  return res;
}
