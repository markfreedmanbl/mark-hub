import { thresholds } from "@/src/config/thresholds";
import { googleConfigured, markEmail } from "@/src/google/auth";
import { getCalendarApi, type CalendarEvent } from "@/src/google/calendar";
import { newId } from "@/src/lib/hash";
import { log } from "@/src/lib/logger";
import { minutesBetween, truncate } from "@/src/lib/time";
import { getSystemValue, setSystemValue } from "@/src/notion/runlog";
import type { RawEvent, SourceAdapter } from "./types";

const SYNC_KEY = "calendar.syncToken";

function selfStatus(e: CalendarEvent): CalendarEvent["attendees"][number]["responseStatus"] | undefined {
  return e.attendees.find((a) => a.self)?.responseStatus;
}

function overlaps(a: CalendarEvent, b: CalendarEvent): boolean {
  if (!a.start || !a.end || !b.start || !b.end || a.allDay || b.allDay) return false;
  return Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
}

/** Pure: a set of events → invite / conflict / prep events. Exported for tests. */
export function calendarEventsToRawEvents(events: CalendarEvent[], now: Date, me: string | undefined): RawEvent[] {
  const out: RawEvent[] = [];
  const upcoming = events.filter((e) => e.status !== "cancelled" && e.start && Date.parse(e.start) > now.getTime() - 5 * 60_000);

  for (const e of upcoming) {
    const minutesToStart = e.start ? minutesBetween(now, e.start) : Infinity;
    if (minutesToStart > 14 * 24 * 60) continue;
    const status = selfStatus(e);
    const common = {
      source: "Calendar" as const,
      link: e.htmlLink,
      occurredAt: e.updated ?? now.toISOString(),
    };
    if (status === "needsAction") {
      const soon = minutesToStart <= thresholds.meetingSoonMinutes;
      out.push({
        ...common,
        kind: "calendar_invite",
        externalId: `${e.id}:invite`,
        title: `Invite needs response: ${truncate(e.summary, 70)} (${e.start})`,
        context: {
          from: e.organizerEmail,
          fromId: e.organizerEmail,
          threadKey: `calendar:${e.id}`,
          body: truncate(e.description, 2000),
          meta: { eventId: e.id, start: e.start ?? null, end: e.end ?? null, attendees: e.attendees.length, minutesToStart: Math.round(minutesToStart) },
        },
        preset: { category: "decision", urgency: soon ? 5 : minutesToStart < 24 * 60 ? 4 : 3, ownerAgent: "scheduler", autonomy: "L1", due: e.start, summary: `Respond to "${e.summary}" from ${e.organizerEmail ?? "unknown"} starting ${e.start}.` },
      });
    }
    // Prep: external meeting within 24h that Mark accepted (or organises).
    const external = me ? e.attendees.some((a) => !a.self && a.email && a.email.split("@")[1] !== me.split("@")[1]) : false;
    if (minutesToStart <= 24 * 60 && e.attendees.length > 1 && external && (status === "accepted" || e.organizerEmail === me)) {
      out.push({
        ...common,
        kind: "calendar_prep",
        externalId: `${e.id}:prep`,
        title: `Prep: ${truncate(e.summary, 70)} at ${e.start}`,
        context: { threadKey: `calendar:${e.id}`, body: truncate(e.description, 2000), meta: { eventId: e.id, start: e.start ?? null, attendees: e.attendees.map((a) => a.email).join(", ") } },
        preset: { category: "fyi", urgency: 2, ownerAgent: "none", autonomy: "L0", status: "awaiting_mark", due: e.start, summary: `External meeting "${e.summary}" in ${Math.round(minutesToStart / 60)}h; attendees: ${e.attendees.filter((a) => !a.self).map((a) => a.email).join(", ")}.` },
      });
    }
  }

  // Conflicts between accepted events in the next 48h.
  const accepted = upcoming.filter((e) => selfStatus(e) === "accepted" || (!e.attendees.length && !e.allDay)).filter((e) => e.start && minutesBetween(now, e.start) <= 48 * 60);
  for (let i = 0; i < accepted.length; i++) {
    for (let j = i + 1; j < accepted.length; j++) {
      const a = accepted[i]!;
      const b = accepted[j]!;
      if (!overlaps(a, b)) continue;
      const ids = [a.id, b.id].sort();
      out.push({
        source: "Calendar",
        kind: "calendar_conflict",
        externalId: `conflict:${ids.join("+")}`,
        title: `Conflict: "${truncate(a.summary, 40)}" overlaps "${truncate(b.summary, 40)}"`,
        link: a.htmlLink,
        context: { threadKey: `calendar:${a.id}`, meta: { eventIds: ids.join(","), start: a.start ?? null } },
        occurredAt: now.toISOString(),
        preset: { category: "decision", urgency: minutesBetween(now, a.start!) <= thresholds.meetingSoonMinutes ? 5 : 3, ownerAgent: "scheduler", autonomy: "L1", due: a.start, summary: `Two accepted meetings overlap at ${a.start}: "${a.summary}" and "${b.summary}".` },
      });
    }
  }
  return out;
}

async function sync(now: Date): Promise<RawEvent[]> {
  const api = getCalendarApi();
  const token = await getSystemValue(SYNC_KEY);
  let res = await api.listChanged(token, 14);
  if (res.fullResyncNeeded) res = await api.listChanged(undefined, 14);
  if (res.nextSyncToken) await setSystemValue(SYNC_KEY, res.nextSyncToken);
  // Conflicts and prep need the full upcoming picture, not just the delta.
  const upcoming = await api.listUpcoming(48);
  const merged = new Map<string, CalendarEvent>();
  for (const e of [...upcoming, ...res.events]) merged.set(e.id, e);
  return calendarEventsToRawEvents([...merged.values()], now, markEmail());
}

export const calendarAdapter: SourceAdapter = {
  name: "Calendar",
  enabled: () => googleConfigured(),
  /** Push notifications carry no body; any notification triggers an incremental sync. */
  async normalise(_raw, meta) {
    if (meta?.resourceState === "sync") return [];
    return sync(new Date());
  },
  async poll(now) {
    try {
      return await sync(now);
    } catch (e) {
      log.warn("calendar poll failed", { error: String(e) });
      return [];
    }
  },
  async isResolved(item) {
    const eventId = item.context?.meta?.eventId as string | undefined;
    if (!eventId || item.kind !== "calendar_invite") return false;
    const upcoming = await getCalendarApi().listUpcoming(14 * 24);
    const e = upcoming.find((x) => x.id === eventId);
    if (!e) return true; // event gone or passed
    return selfStatus(e) !== "needsAction";
  },
};

/** Daily cron: (re)create the push channel. Channels expire; we keep one active at a time. */
export async function renewCalendarChannel(address: string, token: string): Promise<void> {
  const api = getCalendarApi();
  const prev = await getSystemValue("calendar.channel");
  if (prev) {
    const [id, resourceId] = prev.split("|");
    if (id && resourceId) await api.stopChannel(id, resourceId).catch(() => undefined);
  }
  const channelId = newId("cal").replace(/_/g, "-");
  const res = await api.watch(channelId, address, token);
  await setSystemValue("calendar.channel", `${channelId}|${res.resourceId}`);
}
