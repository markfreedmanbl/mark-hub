import { isInsideWindow } from "@/src/config/window";
import { thresholds } from "@/src/config/thresholds";
import { ingest } from "@/src/intake";
import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { adapterFor, enabledAdapters } from "@/src/sources/registry";
import type { Item } from "@/src/types/item";
import { reminderDue } from "@/src/workers/reminder";
import { wakeSnoozed } from "@/src/actions/approvals";
import { notifyErrorThrottled, pingsInLastHour, sendRealtimePing } from "./deliver";
import { sendDigestIfDue } from "./digest";

export interface TickReport {
  polled: Record<string, number>;
  created: string[];
  resolved: string[];
  reminded: string[];
  woken: string[];
  digest?: { slot: string; count?: number };
  errors: string[];
}

/**
 * The 5-minute heartbeat. Everything here is idempotent:
 *  1. poll fallbacks for every enabled source → intake
 *  2. resolve open items the source says Mark has dealt with
 *  3. wake snoozed items
 *  4. send a digest if a slot is due (a digest also counts as a reminder for waiting agents)
 *  5. send due reminders (agent_waiting items) inside the window, under the ping budget
 * Returns ids of newly created items so the caller can start pipeline runs.
 */
export async function runTick(now: Date = new Date()): Promise<TickReport> {
  const report: TickReport = { polled: {}, created: [], resolved: [], reminded: [], woken: [], errors: [] };
  const store = getStore();

  for (const adapter of enabledAdapters()) {
    if (!adapter.poll) continue;
    try {
      const events = await adapter.poll(now);
      report.polled[adapter.name] = events.length;
      const res = await ingest(events, now);
      report.created.push(...res.created.map((i) => i.id));
      report.resolved.push(...res.resolved.map((i) => i.id));
    } catch (e) {
      report.errors.push(`${adapter.name}: ${String(e)}`);
      await notifyErrorThrottled(`poll:${adapter.name}`, e, now);
    }
  }

  let open: Item[] = [];
  try {
    open = await store.items.query({ status: ["awaiting_mark", "drafted"], limit: 300 });
  } catch (e) {
    report.errors.push(`query: ${String(e)}`);
    await notifyErrorThrottled("tick:query", e, now);
  }

  for (const item of open) {
    const adapter = adapterFor(item.source);
    if (!adapter?.isResolved || !adapter.enabled()) continue;
    try {
      if (await adapter.isResolved(item, now)) {
        await store.items.update(item.id, { status: "done", decision: "auto_resolved", decisionNote: "Resolved at source" });
        report.resolved.push(item.id);
      }
    } catch (e) {
      report.errors.push(`isResolved:${item.id}: ${String(e)}`);
    }
  }

  try {
    report.woken = (await wakeSnoozed(now)).map((i) => i.id);
  } catch (e) {
    report.errors.push(`wake: ${String(e)}`);
  }

  try {
    const d = await sendDigestIfDue(now);
    if (d.sent && d.slot) report.digest = { slot: d.slot, count: d.count };
  } catch (e) {
    report.errors.push(`digest: ${String(e)}`);
    await notifyErrorThrottled("tick:digest", e, now);
  }

  if (isInsideWindow(now)) {
    let budget = thresholds.maxRealtimePingsPerHour - (await pingsInLastHour(now));
    for (const item of open) {
      if (budget <= 0) break;
      if (report.resolved.includes(item.id)) continue;
      const fresh = await store.items.get(item.id);
      if (!fresh || fresh.status !== "awaiting_mark") continue;
      const r = reminderDue(fresh, now);
      if (!r.due) continue;
      try {
        await sendRealtimePing(fresh, now, `:hourglass_flowing_sand: *Waiting on you for ${Math.round(r.minutesWaiting)} min*`);
        report.reminded.push(fresh.id);
        budget--;
      } catch (e) {
        report.errors.push(`remind:${fresh.id}: ${String(e)}`);
        await notifyErrorThrottled("tick:remind", e, now);
      }
    }
  }

  log.info("tick done", { ...report, created: report.created.length, resolved: report.resolved.length });
  return report;
}
