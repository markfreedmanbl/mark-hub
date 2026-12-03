import "@/src/lib/bootstrap";
import { runTick } from "@/src/escalator/tick";
import { isCronAuthorized, json, unauthorized } from "@/src/lib/http";
import { startPipelines } from "@/src/workflows/dispatch";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req)) return unauthorized();
  const report = await runTick(new Date());
  await startPipelines(report.created);
  return json(report);
}
