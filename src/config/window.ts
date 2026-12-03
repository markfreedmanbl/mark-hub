import { DateTime } from "luxon";
import { env } from "./env";

export interface WindowConfig {
  timezone: string;
  start: string; // HH:MM
  end: string; // HH:MM
  digestTimes: string[]; // HH:MM
}

export function windowConfig(): WindowConfig {
  const e = env();
  return { timezone: e.TIMEZONE, start: e.WINDOW_START, end: e.WINDOW_END, digestTimes: e.DIGEST_TIMES };
}

function parseHHMM(s: string): { hour: number; minute: number } {
  const [h, m] = s.split(":").map(Number);
  return { hour: h ?? 0, minute: m ?? 0 };
}

export function toLocal(now: Date | string, cfg: WindowConfig = windowConfig()): DateTime {
  const dt = typeof now === "string" ? DateTime.fromISO(now) : DateTime.fromJSDate(now);
  return dt.setZone(cfg.timezone);
}

/** True when `now` falls inside [start, end) local time. */
export function isInsideWindow(now: Date | string, cfg: WindowConfig = windowConfig()): boolean {
  const local = toLocal(now, cfg);
  const s = parseHHMM(cfg.start);
  const e = parseHHMM(cfg.end);
  const minutes = local.hour * 60 + local.minute;
  const startM = s.hour * 60 + s.minute;
  const endM = e.hour * 60 + e.minute;
  return minutes >= startM && minutes < endM;
}

/** The next moment the window opens at or after `now` (returns `now` if already inside). */
export function nextWindowOpen(now: Date | string, cfg: WindowConfig = windowConfig()): Date {
  if (isInsideWindow(now, cfg)) return typeof now === "string" ? new Date(now) : now;
  const local = toLocal(now, cfg);
  const s = parseHHMM(cfg.start);
  let open = local.set({ hour: s.hour, minute: s.minute, second: 0, millisecond: 0 });
  if (open <= local) open = open.plus({ days: 1 });
  return open.toJSDate();
}

/** Start of the next day's window (used by "snooze tomorrow"). */
export function tomorrowWindowOpen(now: Date | string, cfg: WindowConfig = windowConfig()): Date {
  const local = toLocal(now, cfg);
  const s = parseHHMM(cfg.start);
  return local.plus({ days: 1 }).set({ hour: s.hour, minute: s.minute, second: 0, millisecond: 0 }).toJSDate();
}

/** End of today's window in local time (used for "same day" email due). */
export function todayWindowEnd(now: Date | string, cfg: WindowConfig = windowConfig()): Date {
  const local = toLocal(now, cfg);
  const e = parseHHMM(cfg.end);
  return local.set({ hour: e.hour, minute: e.minute, second: 0, millisecond: 0 }).toJSDate();
}

/** A missed digest slot is still sent for this long after its time; after that the next slot catches everything. */
export const DIGEST_GRACE_MINUTES = 90;

/**
 * Which digest slot (HH:MM) is due at `now`, if any. A slot is due when local
 * time is within [slot, slot + grace) and the slot has not been sent today.
 * `sentToday` holds the labels already sent.
 */
export function dueDigestSlot(
  now: Date | string,
  sentToday: ReadonlySet<string>,
  cfg: WindowConfig = windowConfig(),
  graceMinutes: number = DIGEST_GRACE_MINUTES,
): string | undefined {
  const local = toLocal(now, cfg);
  const minutes = local.hour * 60 + local.minute;
  const slots = [...cfg.digestTimes].sort();
  let due: string | undefined;
  for (const slot of slots) {
    const { hour, minute } = parseHHMM(slot);
    const slotM = hour * 60 + minute;
    if (minutes >= slotM && minutes < slotM + graceMinutes && !sentToday.has(slot)) due = slot;
  }
  // Never send a digest outside the operating window.
  if (due && !isInsideWindow(now, cfg)) return undefined;
  return due;
}

/** Local calendar day key, e.g. 2026-12-03, for "sent today" bookkeeping. */
export function localDayKey(now: Date | string, cfg: WindowConfig = windowConfig()): string {
  return toLocal(now, cfg).toISODate() ?? "";
}

/** Parse a user phrase like "3pm", "15:00", "tomorrow", "1h" into a wake Date. */
export function parseSnoozeUntil(phrase: string, now: Date, cfg: WindowConfig = windowConfig()): Date | undefined {
  const p = phrase.trim().toLowerCase();
  const local = toLocal(now, cfg);
  const rel = p.match(/^(\d+)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2]!;
    if (unit.startsWith("m")) return local.plus({ minutes: n }).toJSDate();
    if (unit.startsWith("h")) return local.plus({ hours: n }).toJSDate();
    return local.plus({ days: n }).toJSDate();
  }
  if (p === "tomorrow" || p === "tmrw") return tomorrowWindowOpen(now, cfg);
  const clock = p.match(/^(?:till|until|to)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (clock) {
    let hour = Number(clock[1]);
    const minute = clock[2] ? Number(clock[2]) : 0;
    const ampm = clock[3];
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    let t = local.set({ hour, minute, second: 0, millisecond: 0 });
    if (t <= local) t = t.plus({ days: 1 });
    return t.toJSDate();
  }
  return undefined;
}
