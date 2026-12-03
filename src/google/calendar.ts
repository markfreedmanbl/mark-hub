import { google, type calendar_v3 } from "googleapis";
import { googleAuth } from "./auth";

export interface CalendarAttendee {
  email: string;
  self?: boolean;
  responseStatus?: "needsAction" | "declined" | "tentative" | "accepted";
  organizer?: boolean;
}
export interface CalendarEvent {
  id: string;
  status: "confirmed" | "tentative" | "cancelled";
  summary: string;
  htmlLink?: string;
  start?: string; // ISO (dateTime) or date
  end?: string;
  allDay: boolean;
  organizerEmail?: string;
  attendees: CalendarAttendee[];
  description?: string;
  updated?: string;
}

/** Narrow Calendar surface used by the adapter and the Scheduler worker. Faked in tests. */
export interface CalendarApi {
  /** Incremental sync. Pass undefined to do a full sync of the next `daysAhead` days. */
  listChanged(syncToken: string | undefined, daysAhead: number): Promise<{ events: CalendarEvent[]; nextSyncToken?: string; fullResyncNeeded?: boolean }>;
  listUpcoming(hoursAhead: number): Promise<CalendarEvent[]>;
  watch(channelId: string, address: string, token: string): Promise<{ resourceId: string; expiration?: string }>;
  stopChannel(channelId: string, resourceId: string): Promise<void>;
  /** EXTERNAL. Only src/actions/execute.ts may call this, after the guard. */
  respond(eventId: string, response: "accepted" | "declined" | "tentative"): Promise<void>;
}

type RawEvent = calendar_v3.Schema$Event;

function toEvent(e: RawEvent): CalendarEvent {
  return {
    id: e.id ?? "",
    status: (e.status as CalendarEvent["status"]) ?? "confirmed",
    summary: e.summary ?? "(no title)",
    htmlLink: e.htmlLink ?? undefined,
    start: e.start?.dateTime ?? e.start?.date ?? undefined,
    end: e.end?.dateTime ?? e.end?.date ?? undefined,
    allDay: !e.start?.dateTime,
    organizerEmail: e.organizer?.email ?? undefined,
    attendees: (e.attendees ?? []).map((a) => ({ email: a.email ?? "", self: a.self ?? undefined, responseStatus: (a.responseStatus as CalendarAttendee["responseStatus"]) ?? undefined, organizer: a.organizer ?? undefined })),
    description: e.description ?? undefined,
    updated: e.updated ?? undefined,
  };
}

export function createRealCalendarApi(): CalendarApi {
  const cal = google.calendar({ version: "v3", auth: googleAuth() });
  return {
    async listChanged(syncToken, daysAhead) {
      const events: CalendarEvent[] = [];
      let pageToken: string | undefined;
      let nextSyncToken: string | undefined;
      try {
        do {
          const res = await cal.events.list({
            calendarId: "primary",
            singleEvents: true,
            maxResults: 250,
            pageToken,
            ...(syncToken
              ? { syncToken }
              : { timeMin: new Date().toISOString(), timeMax: new Date(Date.now() + daysAhead * 86400_000).toISOString() }),
          });
          for (const e of res.data.items ?? []) events.push(toEvent(e));
          pageToken = res.data.nextPageToken ?? undefined;
          nextSyncToken = res.data.nextSyncToken ?? nextSyncToken;
        } while (pageToken);
        return { events, nextSyncToken };
      } catch (e) {
        const status = (e as { code?: number; response?: { status?: number } }).code ?? (e as { response?: { status?: number } }).response?.status;
        if (status === 410) return { events: [], fullResyncNeeded: true };
        throw e;
      }
    },
    async listUpcoming(hoursAhead) {
      const res = await cal.events.list({
        calendarId: "primary",
        singleEvents: true,
        orderBy: "startTime",
        timeMin: new Date().toISOString(),
        timeMax: new Date(Date.now() + hoursAhead * 3600_000).toISOString(),
        maxResults: 100,
      });
      return (res.data.items ?? []).map(toEvent);
    },
    async watch(channelId, address, token) {
      const res = await cal.events.watch({ calendarId: "primary", requestBody: { id: channelId, type: "web_hook", address, token } });
      return { resourceId: res.data.resourceId ?? "", expiration: res.data.expiration ?? undefined };
    },
    async stopChannel(channelId, resourceId) {
      await cal.channels.stop({ requestBody: { id: channelId, resourceId } });
    },
    async respond(eventId, response) {
      const existing = await cal.events.get({ calendarId: "primary", eventId });
      const attendees = (existing.data.attendees ?? []).map((a) => (a.self ? { ...a, responseStatus: response } : a));
      await cal.events.patch({ calendarId: "primary", eventId, sendUpdates: "all", requestBody: { attendees } });
    },
  };
}

let api: CalendarApi | undefined;
export function setCalendarApi(a: CalendarApi | undefined): void {
  api = a;
}
export function getCalendarApi(): CalendarApi {
  if (!api) api = createRealCalendarApi();
  return api;
}
