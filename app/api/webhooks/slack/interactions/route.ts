import "@/src/lib/bootstrap";
import { after } from "next/server";
import { approveItem, markDone, rejectItem, snoozeItem } from "@/src/actions/approvals";
import { requireEnv } from "@/src/config/env";
import { tomorrowWindowOpen } from "@/src/config/window";
import { getStore } from "@/src/notion";
import { json, unauthorized } from "@/src/lib/http";
import { log } from "@/src/lib/logger";
import { editModal } from "@/src/slack/blocks";
import { slackBot } from "@/src/slack/client";
import { verifySlackSignature } from "@/src/slack/verify";
import type { ButtonVerb } from "@/src/slack/blocks";

export const runtime = "nodejs";

interface BlockActionsPayload {
  type: "block_actions";
  user: { id: string };
  trigger_id: string;
  response_url?: string;
  message?: { ts: string; blocks?: Array<{ type: string; block_id?: string }> };
  channel?: { id: string };
  actions: Array<{ action_id: string; value?: string; block_id?: string }>;
}
interface ViewSubmissionPayload {
  type: "view_submission";
  user: { id: string };
  view: { callback_id: string; private_metadata: string; state: { values: Record<string, Record<string, { value?: string }>> } };
}

async function replaceActions(payload: BlockActionsPayload, itemId: string, status: string): Promise<void> {
  if (!payload.response_url || !payload.message?.blocks) return;
  const blocks = payload.message.blocks.map((b) => (b.block_id === `actions:${itemId}` ? { type: "context", elements: [{ type: "mrkdwn", text: status }] } : b));
  await fetch(payload.response_url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ replace_original: true, blocks }) });
}

/** Slack interactivity: buttons on digests/pings and the Edit modal. */
export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  const ok = verifySlackSignature(requireEnv("SLACK_SIGNING_SECRET"), raw, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"));
  if (!ok) return unauthorized("bad slack signature");
  const params = new URLSearchParams(raw);
  const payload = JSON.parse(params.get("payload") ?? "{}") as BlockActionsPayload | ViewSubmissionPayload;
  const markId = requireEnv("MARK_SLACK_USER_ID");
  if (payload.user?.id !== markId) return unauthorized("not mark"); // single user: only Mark may click

  if (payload.type === "view_submission") {
    const itemId = payload.view.private_metadata;
    const text = payload.view.state.values.draft?.text?.value ?? "";
    after(async () => {
      const r = await approveItem(itemId, "slack_button", text).catch((e) => ({ ok: false, message: String(e) }));
      await slackBot().chat.postMessage({ channel: markId, text: `${r.ok ? "✅" : "⚠️"} ${r.message}` }).catch(() => undefined);
    });
    return json({ response_action: "clear" });
  }

  if (payload.type !== "block_actions") return json({ ok: true });
  const action = payload.actions[0];
  if (!action) return json({ ok: true });
  const [verb, itemId] = action.action_id.split(":") as [ButtonVerb, string];
  if (!itemId) return json({ ok: true });

  if (verb === "edit") {
    const item = await getStore().items.get(itemId);
    if (item) await slackBot().views.open({ trigger_id: payload.trigger_id, view: editModal(item) as never });
    return json({ ok: true });
  }
  if (verb === "open") return json({ ok: true });

  after(async () => {
    try {
      const now = new Date();
      const r =
        verb === "approve" ? await approveItem(itemId, "slack_button")
        : verb === "reject" ? await rejectItem(itemId)
        : verb === "done" ? await markDone(itemId)
        : verb === "snooze1h" ? await snoozeItem(itemId, "1h", now)
        : verb === "snoozeTomorrow" ? await snoozeItem(itemId, tomorrowWindowOpen(now), now)
        : { ok: false, message: `unknown action ${verb}` };
      await replaceActions(payload, itemId, `${r.ok ? "✅" : "⚠️"} ${r.message}`);
    } catch (e) {
      log.error("interaction failed", { verb, itemId, error: String(e) });
      await replaceActions(payload, itemId, `⚠️ ${String(e).slice(0, 200)}`).catch(() => undefined);
    }
  });
  return json({ ok: true });
}
