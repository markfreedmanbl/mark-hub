import "@/src/lib/bootstrap";
import { isHubUser } from "@/auth";
import { runCommandText } from "@/src/commands";
import { badRequest, json, unauthorized } from "@/src/lib/http";

export const runtime = "nodejs";

/**
 * Shared command endpoint for the hub (typed) and voice (transcript).
 * Body: { text, source: "hub" | "voice", confirmed?: boolean }
 * Voice approvals of external actions come back with needsConfirm until the
 * client re-posts with confirmed: true (after Mark says or taps "confirm").
 */
export async function POST(req: Request): Promise<Response> {
  if (!(await isHubUser())) return unauthorized();
  const body = (await req.json().catch(() => ({}))) as { text?: string; source?: "hub" | "voice"; confirmed?: boolean };
  if (!body.text?.trim()) return badRequest("text required");
  const out = await runCommandText(body.text, { via: body.source === "voice" ? "voice" : "hub", confirmed: !!body.confirmed });
  const spoken = out.results.map((r) => r.message).join(". ") || (out.unparsed ? `I did not understand: ${out.unparsed}` : "Nothing to do.");
  return json({ ...out, spoken });
}
