import { WebClient } from "@slack/web-api";
import { env, requireEnv } from "@/src/config/env";

let bot: WebClient | undefined;
let user: WebClient | undefined;

export function slackBot(): WebClient {
  if (!bot) bot = new WebClient(requireEnv("SLACK_BOT_TOKEN"));
  return bot;
}

/** User-token client. Read-only by policy: see src/actions/guard.ts. */
export function slackUser(): WebClient | undefined {
  const token = env().SLACK_USER_TOKEN;
  if (!token) return undefined;
  if (!user) user = new WebClient(token);
  return user;
}

export function markSlackId(): string {
  return requireEnv("MARK_SLACK_USER_ID");
}

export function slackPermalink(teamDomain: string | undefined, channel: string, ts: string): string {
  const p = ts.replace(".", "");
  return teamDomain ? `https://${teamDomain}.slack.com/archives/${channel}/p${p}` : `slack://channel?id=${channel}&message=${ts}`;
}

/** Minimal surface used by the escalator; swapped for a fake in tests. */
export interface MarkMessenger {
  dm(blocks: unknown[], text: string): Promise<{ channel: string; ts: string }>;
  update(channel: string, ts: string, blocks: unknown[], text: string): Promise<void>;
}

let messenger: MarkMessenger | undefined;

export function setMarkMessenger(m: MarkMessenger | undefined): void {
  messenger = m;
}

export function getMarkMessenger(): MarkMessenger {
  if (messenger) return messenger;
  messenger = {
    async dm(blocks, text) {
      const client = slackBot();
      const open = await client.conversations.open({ users: markSlackId() });
      const channel = open.channel?.id;
      if (!channel) throw new Error("could not open DM with Mark");
      const res = await client.chat.postMessage({ channel, text, blocks: blocks as never, unfurl_links: false });
      return { channel, ts: res.ts ?? "" };
    },
    async update(channel, ts, blocks, text) {
      await slackBot().chat.update({ channel, ts, text, blocks: blocks as never });
    },
  };
  return messenger;
}
