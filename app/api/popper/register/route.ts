import "@/src/lib/bootstrap";
import { isHubUser } from "@/auth";
import { env } from "@/src/config/env";
import { badRequest, hasSharedSecret, json, unauthorized } from "@/src/lib/http";
import { closePopperRun, listRegisteredPopperRuns, registerPopperRun } from "@/src/sources/popper";

export const runtime = "nodejs";

/**
 * Register a Popper invocation for polling. Auth: hub session or the personal
 * tools secret (`X-Hook-Secret`, same value as CLAUDE_HOOK_SECRET).
 *   POST { invocationId, label? }         → registers
 *   POST { invocationId, close: true }    → stops polling (acknowledged)
 *   GET                                   → lists registered runs
 */
async function authorised(req: Request): Promise<boolean> {
  return hasSharedSecret(req, "x-hook-secret", env().CLAUDE_HOOK_SECRET) || (await isHubUser());
}

export async function POST(req: Request): Promise<Response> {
  if (!(await authorised(req))) return unauthorized();
  const body = (await req.json().catch(() => ({}))) as { invocationId?: string; label?: string; close?: boolean };
  if (!body.invocationId) return badRequest("invocationId required");
  if (body.close) await closePopperRun(body.invocationId);
  else await registerPopperRun(body.invocationId, body.label);
  return json({ ok: true });
}

export async function GET(req: Request): Promise<Response> {
  if (!(await authorised(req))) return unauthorized();
  return json({ runs: await listRegisteredPopperRuns(new Date()) });
}
