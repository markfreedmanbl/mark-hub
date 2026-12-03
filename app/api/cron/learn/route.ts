import "@/src/lib/bootstrap";
import { toLocal } from "@/src/config/window";
import { runWeeklyLearning } from "@/src/learning";
import { isCronAuthorized, json, unauthorized } from "@/src/lib/http";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Weekly learning job. vercel.json fires this at 20:00 and 21:00 UTC on
 * Fridays; only the firing that lands at 16:xx New York time runs (DST-safe).
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req)) return unauthorized();
  const local = toLocal(new Date());
  const force = new URL(req.url).searchParams.get("force") === "1";
  if (!force && !(local.weekday === 5 && local.hour === 16)) return json({ skipped: `not 16:00 local (${local.toFormat("ccc HH:mm")})` });
  const result = await runWeeklyLearning(new Date());
  return json(result);
}
