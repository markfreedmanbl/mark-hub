import "@/src/lib/bootstrap";
import { isHubUser } from "@/auth";
import { approveItem, markDone, rejectItem, snoozeItem } from "@/src/actions/approvals";
import { getStore } from "@/src/notion";
import { badRequest, json, unauthorized } from "@/src/lib/http";

export const runtime = "nodejs";

type Body = { action: "approve" | "reject" | "snooze" | "done" | "save_draft"; draft?: string; note?: string; until?: string };

/** Hub item actions. Approve with an edited draft = decision "edited" + fresh approval hash. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await isHubUser())) return unauthorized();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as Body;
  switch (body.action) {
    case "approve":
      return json(await approveItem(id, "hub", body.draft));
    case "reject":
      return json(await rejectItem(id, body.note));
    case "snooze":
      return json(await snoozeItem(id, body.until ?? "1h"));
    case "done":
      return json(await markDone(id, body.note));
    case "save_draft": {
      const item = await getStore().items.get(id);
      if (!item) return badRequest("no such item");
      const action = item.proposedAction && (item.proposedAction.kind === "slack_reply" || item.proposedAction.kind === "slack_nudge") ? { ...item.proposedAction, text: body.draft ?? "" } : item.proposedAction;
      const updated = await getStore().items.update(id, { draft: body.draft, proposedAction: action });
      return json({ ok: true, item: updated, message: "Draft saved." });
    }
    default:
      return badRequest("unknown action");
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await isHubUser())) return unauthorized();
  const { id } = await ctx.params;
  const item = await getStore().items.get(id);
  return item ? json(item) : badRequest("no such item");
}
