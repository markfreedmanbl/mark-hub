import "@/src/lib/bootstrap";
import { after } from "next/server";
import { env } from "@/src/config/env";
import { ingest } from "@/src/intake";
import { safeEqual } from "@/src/lib/hash";
import { json, unauthorized } from "@/src/lib/http";
import { log } from "@/src/lib/logger";
import { calendarAdapter } from "@/src/sources/calendar";
import { startPipelines } from "@/src/workflows/dispatch";

export const runtime = "nodejs";

/** Google Calendar push: no body; identity is the channel token we set when watching. */
export async function POST(req: Request): Promise<Response> {
  const expected = env().CALENDAR_CHANNEL_TOKEN;
  const token = req.headers.get("x-goog-channel-token") ?? "";
  if (!expected || !safeEqual(token, expected)) return unauthorized("bad channel token");
  const resourceState = req.headers.get("x-goog-resource-state") ?? "";
  after(async () => {
    try {
      const events = await calendarAdapter.normalise(undefined, { resourceState });
      const res = await ingest(events);
      await startPipelines(res.created.map((i) => i.id));
    } catch (e) {
      log.error("calendar intake failed", { error: String(e) });
    }
  });
  return json({ ok: true });
}
