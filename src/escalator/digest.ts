import { dueDigestSlot, localDayKey, windowConfig } from "@/src/config/window";
import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { recordMarker, setSystemValue } from "@/src/notion/runlog";
import { digestBlocks, type DigestSections } from "@/src/slack/blocks";
import { getMarkMessenger } from "@/src/slack/client";
import type { Item } from "@/src/types/item";
import { digestSection } from "./decide";

const DIGEST_AGENT = "digest";

/** Pure: split awaiting items into digest sections, sorted by urgency then age. */
export function buildDigestSections(items: Item[]): DigestSections {
  const sections: DigestSections = { decisions: [], waitingAgents: [], drafts: [], hubOnlyCount: 0 };
  const sorted = [...items].sort((a, b) => (b.urgency ?? 0) - (a.urgency ?? 0) || (a.created < b.created ? -1 : 1));
  for (const it of sorted) {
    const s = digestSection(it);
    if (!s) {
      if (it.status === "awaiting_mark" && it.category !== "ignore") sections.hubOnlyCount++;
      continue;
    }
    sections[s].push(it);
  }
  return sections;
}

export async function digestSlotsSentToday(now: Date): Promise<Set<string>> {
  const day = localDayKey(now);
  const rows = await getStore().runLog.query({ agent: DIGEST_AGENT, outcomePrefix: `sent:${day}:`, since: new Date(now.getTime() - 36 * 3600_000).toISOString(), limit: 20 });
  const out = new Set<string>();
  for (const r of rows) {
    const m = r.outcome.match(/^sent:\d{4}-\d{2}-\d{2}:(\d{2}:\d{2})/);
    if (m?.[1]) out.add(m[1]);
  }
  return out;
}

/** Called by the tick. Sends at most one digest per slot per local day, inside the window. */
export async function sendDigestIfDue(now: Date = new Date()): Promise<{ sent: boolean; slot?: string; count?: number }> {
  const sent = await digestSlotsSentToday(now);
  const slot = dueDigestSlot(now, sent, windowConfig());
  if (!slot) return { sent: false };
  const result = await sendDigest(slot, now);
  return { sent: true, slot, count: result.count };
}

export async function sendDigest(slotLabel: string, now: Date = new Date()): Promise<{ count: number }> {
  const store = getStore();
  const awaiting = await store.items.query({ status: "awaiting_mark", limit: 300 });
  const sections = buildDigestSections(awaiting);
  const { blocks, text, order } = digestBlocks(slotLabel, sections, now);
  await getMarkMessenger().dm(blocks, text);
  // A digest counts as a reminder for waiting agents: it advances their reminder
  // stage so Mark is not pinged separately for something he just read.
  for (const it of sections.waitingAgents) {
    await store.items.update(it.id, { lastReminded: now.toISOString(), reminderCount: it.reminderCount + 1 }).catch(() => undefined);
  }
  // Remember the numbering so "approve 2" resolves to the right item.
  await setSystemValue("digest.lastOrder", order.map((i) => i.id).join(","));
  await recordMarker(DIGEST_AGENT, `sent:${localDayKey(now)}:${slotLabel}:${order.length}`, { at: now });
  log.info("digest sent", { slot: slotLabel, count: order.length });
  return { count: order.length };
}
