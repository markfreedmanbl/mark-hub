import "@/src/lib/bootstrap";
import { env } from "@/src/config/env";
import { notifyErrorThrottled } from "@/src/escalator/deliver";
import { googleConfigured } from "@/src/google/auth";
import { isCronAuthorized, json, unauthorized } from "@/src/lib/http";
import { recordMarker } from "@/src/notion/runlog";
import { renewCalendarChannel } from "@/src/sources/calendar";
import { renewGmailWatch } from "@/src/sources/gmail";

export const runtime = "nodejs";

/** Daily: Gmail users.watch expires after 7 days; Calendar channels after ~a week. */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req)) return unauthorized();
  const out: Record<string, string> = {};
  if (!googleConfigured()) return json({ skipped: "google not configured" });
  const e = env();
  try {
    if (e.GMAIL_PUBSUB_TOPIC) {
      const r = await renewGmailWatch(e.GMAIL_PUBSUB_TOPIC);
      out.gmail = `historyId ${r.historyId}, expires ${r.expiration ?? "?"}`;
      await recordMarker("system", `watch:gmail:${r.historyId}`);
    }
  } catch (err) {
    out.gmail = `error: ${String(err)}`;
    await notifyErrorThrottled("renew:gmail", err);
  }
  try {
    if (e.CALENDAR_CHANNEL_TOKEN) {
      await renewCalendarChannel(`${e.APP_URL.replace(/\/$/, "")}/api/webhooks/calendar`, e.CALENDAR_CHANNEL_TOKEN);
      out.calendar = "channel renewed";
      await recordMarker("system", "watch:calendar");
    }
  } catch (err) {
    out.calendar = `error: ${String(err)}`;
    await notifyErrorThrottled("renew:calendar", err);
  }
  return json(out);
}
