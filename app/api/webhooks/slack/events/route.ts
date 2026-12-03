import "@/src/lib/bootstrap";
import { after } from "next/server";
import { env, requireEnv } from "@/src/config/env";
import { runCommandText } from "@/src/commands";
import { ingest } from "@/src/intake";
import { json, unauthorized } from "@/src/lib/http";
import { log } from "@/src/lib/logger";
import { slackBot } from "@/src/slack/client";
import { verifySlackSignature } from "@/src/slack/verify";
import { slackAdapter } from "@/src/sources/slack";
import { startPipelines } from "@/src/workflows/dispatch";

export const runtime = "nodejs";

interface Envelope {
  type: string;
  challenge?: string;
  event?: { type: string; user?: string; bot_id?: string; channel: string; channel_type?: string; text?: string; ts: string; thread_ts?: string; subtype?: string };
}

/** Slack Events API. Must ack within 3 s, so all work happens in `after()`. */
export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  const ok = verifySlackSignature(requireEnv("SLACK_SIGNING_SECRET"), raw, req.headers.get("x-slack-request-timestamp"), req.headers.get("x-slack-signature"));
  if (!ok) return unauthorized("bad slack signature");
  const body = JSON.parse(raw) as Envelope;
  if (body.type === "url_verification") return json({ challenge: body.challenge });
  if (req.headers.get("x-slack-retry-num")) return json({ ok: true }); // Slack retry of something we already took
  if (body.type !== "event_callback" || !body.event) return json({ ok: true });

  const ev = body.event;
  const markId = env().MARK_SLACK_USER_ID;

  // Text commands: Mark DMing the bot.
  if (ev.type === "message" && ev.channel_type === "im" && ev.user === markId && !ev.bot_id && !ev.subtype && ev.text) {
    const text = ev.text;
    const channel = ev.channel;
    after(async () => {
      try {
        const { results, unparsed } = await runCommandText(text, { via: "slack_text" });
        const lines = results.map((r) => `${r.ok ? "✅" : "⚠️"} ${r.message}`);
        if (!results.length) lines.push(unparsed ? `I did not understand: "${unparsed}". Try "help".` : "Try \"help\".");
        await slackBot().chat.postMessage({ channel, text: lines.join("\n") });
      } catch (e) {
        log.error("slack command failed", { error: String(e) });
      }
    });
    return json({ ok: true });
  }

  after(async () => {
    try {
      const events = await slackAdapter.normalise(body);
      const res = await ingest(events);
      await startPipelines(res.created.map((i) => i.id));
    } catch (e) {
      log.error("slack event intake failed", { error: String(e) });
    }
  });
  return json({ ok: true });
}
