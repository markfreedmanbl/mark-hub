import "@/src/lib/bootstrap";
import { after } from "next/server";
import { env } from "@/src/config/env";
import { ingest } from "@/src/intake";
import { badRequest, hasSharedSecret, json, unauthorized } from "@/src/lib/http";
import { log } from "@/src/lib/logger";
import { claudeCodeAdapter } from "@/src/sources/claude-code";
import { startPipelines } from "@/src/workflows/dispatch";

export const runtime = "nodejs";

/**
 * Claude Code hooks (Stop, Notification → item awaiting Mark; UserPromptSubmit → resolve).
 * Auth: `X-Hook-Secret: $CLAUDE_HOOK_SECRET`.
 */
export async function POST(req: Request): Promise<Response> {
  if (!hasSharedSecret(req, "x-hook-secret", env().CLAUDE_HOOK_SECRET)) return unauthorized("bad hook secret");
  const body = await req.json().catch(() => undefined);
  if (!body) return badRequest("invalid json");
  let events;
  try {
    events = await claudeCodeAdapter.normalise(body);
  } catch (e) {
    return badRequest(String(e));
  }
  // Hooks are fire-and-forget on Mark's machine (3 s timeout); do the work after the ack.
  after(async () => {
    try {
      const res = await ingest(events);
      await startPipelines(res.created.map((i) => i.id));
      log.info("claude hook ingested", { created: res.created.length, resolved: res.resolved.length });
    } catch (e) {
      log.error("claude hook intake failed", { error: String(e) });
    }
  });
  return json({ ok: true, events: events.length });
}
