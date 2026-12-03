import { isInsideWindow } from "@/src/config/window";
import { thresholds } from "@/src/config/thresholds";
import { errorMessage, log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { countMarkers, recordMarker } from "@/src/notion/runlog";
import { itemBlocks } from "@/src/slack/blocks";
import { getMarkMessenger } from "@/src/slack/client";
import type { Item } from "@/src/types/item";
import { decide, type EscalationDecision } from "./decide";

const PING_AGENT = "escalator";

export async function pingsInLastHour(now: Date): Promise<number> {
  return countMarkers(PING_AGENT, "ping:", new Date(now.getTime() - 3600_000));
}

/** Has this exact item already been pinged in real time (ever within 7 days)? */
async function alreadyPinged(itemId: string, now: Date): Promise<boolean> {
  return (await countMarkers(PING_AGENT, `ping:${itemId}`, new Date(now.getTime() - 7 * 86400_000))) > 0;
}

/**
 * Escalate a single item right after its worker ran. Only real-time pings
 * happen here; digest and hub-only items simply stay awaiting_mark and are
 * picked up by the digest job.
 */
export async function escalateItem(itemId: string, now: Date = new Date()): Promise<EscalationDecision | undefined> {
  const store = getStore();
  const item = await store.items.get(itemId);
  if (!item) return undefined;
  const decision = decide(item, { insideWindow: isInsideWindow(now), pingsLastHour: await pingsInLastHour(now) });
  log.info("escalation decided", { itemId, channel: decision.channel, reason: decision.reason });
  if (decision.channel !== "realtime") return decision;
  if (await alreadyPinged(itemId, now)) return { channel: "none", reason: "already pinged" };
  await sendRealtimePing(item, now, `:rotating_light: *Needs you now* · ${decision.reason}`);
  return decision;
}

export async function sendRealtimePing(item: Item, now: Date, heading: string): Promise<void> {
  const messenger = getMarkMessenger();
  await messenger.dm(itemBlocks(item, { heading }), `${heading}: ${item.summary ?? item.title}`);
  await recordMarker(PING_AGENT, `ping:${item.id}`, { itemId: item.id, at: now });
  await getStore().items.update(item.id, { lastReminded: now.toISOString(), reminderCount: item.reminderCount + 1 });
}

/** Errors DM Mark at most once per cooldown; everything is in the Run Log regardless. */
export async function notifyErrorThrottled(context: string, err: unknown, now: Date = new Date()): Promise<void> {
  const msg = errorMessage(err);
  log.error("error", { context, error: msg });
  await recordMarker("errors", `error:${context}: ${msg.slice(0, 300)}`, { at: now });
  try {
    if (!isInsideWindow(now)) return;
    const since = new Date(now.getTime() - thresholds.errorDmCooldownMinutes * 60_000);
    const dmsRecently = await countMarkers("errors", "dm-sent", since);
    if (dmsRecently > 0) return;
    const suppressed = await countMarkers("errors", "error:", since);
    const text = `:warning: Mark Hub error in *${context}*: ${msg.slice(0, 300)}${suppressed > 1 ? `\n(${suppressed - 1} other error${suppressed > 2 ? "s" : ""} in the last hour; see the run log)` : ""}`;
    await getMarkMessenger().dm([{ type: "section", text: { type: "mrkdwn", text } }], text);
    await recordMarker("errors", "dm-sent", { at: now });
  } catch (e) {
    log.error("error DM failed", { error: errorMessage(e) });
  }
}
