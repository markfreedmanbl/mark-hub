import { thresholds } from "@/src/config/thresholds";
import { minutesBetween } from "@/src/lib/time";
import type { Item } from "@/src/types/item";
import type { Worker } from "./types";

/**
 * Reminder worker: Claude Code sessions and Popper runs waiting on Mark.
 * On route it just parks the item in awaiting_mark; the cron tick calls
 * `reminderDue` to decide when to nudge.
 */
export const reminderWorker: Worker = {
  name: "reminder",
  allowedActions: ["notify_mark", "none"],
  handles: (item) => item.category === "agent_waiting" || item.kind === "claude_session" || item.kind === "popper_run",
  async run(item) {
    return {
      patch: { status: "awaiting_mark", autonomy: "L0", proposedAction: { kind: "notify_mark", text: item.summary ?? item.title } },
      outcome: "parked:awaiting_mark",
    };
  },
};

/** Reminder schedule (minutes since created) for an item. */
export function reminderSchedule(item: Item): readonly number[] {
  if (item.kind === "claude_session") return thresholds.claudeReminderMinutes;
  if (item.kind === "popper_run") {
    return item.context?.meta?.popperStatus === "input_required" ? thresholds.popperInputRequiredMinutes : thresholds.popperCompletedMinutes;
  }
  return [];
}

/**
 * Pure: is a reminder due now? `reminderCount` is how many have been sent.
 * After the schedule is exhausted the item is digest-only.
 */
export function reminderDue(item: Item, now: Date): { due: boolean; stage: number; minutesWaiting: number } {
  const schedule = reminderSchedule(item);
  const minutesWaiting = minutesBetween(item.created, now);
  const stage = item.reminderCount;
  if (item.status !== "awaiting_mark") return { due: false, stage, minutesWaiting };
  if (stage >= schedule.length) return { due: false, stage, minutesWaiting };
  const threshold = schedule[stage]!;
  if (minutesWaiting < threshold) return { due: false, stage, minutesWaiting };
  // Do not fire two stages back to back: require spacing since the last reminder.
  if (item.lastReminded && stage > 0) {
    const prev = schedule[stage - 1]!;
    if (minutesBetween(item.lastReminded, now) < threshold - prev) return { due: false, stage, minutesWaiting };
  }
  return { due: true, stage, minutesWaiting };
}
