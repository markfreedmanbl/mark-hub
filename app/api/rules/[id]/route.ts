import "@/src/lib/bootstrap";
import { isHubUser } from "@/auth";
import { getStore } from "@/src/notion";
import { badRequest, json, unauthorized } from "@/src/lib/http";

export const runtime = "nodejs";

/** Activate / disable a rule. Only Mark can flip Proposed → Active (never automatic). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await isHubUser())) return unauthorized();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { status?: "Active" | "Disabled" | "Proposed" };
  if (!body.status) return badRequest("status required");
  await getStore().rules.setStatus(id, body.status);
  return json({ ok: true });
}
