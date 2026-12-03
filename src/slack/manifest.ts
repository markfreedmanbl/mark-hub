/**
 * Slack app manifest. Scopes are the minimum for Phase 1 + 2:
 *  bot:  chat:write (DM Mark), im:history/im:read/im:write (bot DM channel), app_mentions:read,
 *        channels:history + groups:history (mentions in channels the bot is added to), users:read
 *  user: im:history, im:read, mpim:history, channels:history, groups:history, search:read (find mentions/DMs waiting on Mark),
 *        chat:write (ONLY used after an explicit approval, to post Mark's approved reply as Mark)
 */
export function slackManifestYaml(appUrl: string): string {
  const base = appUrl.replace(/\/$/, "");
  return `display_information:
  name: Mark Hub
  description: Personal triage assistant. Only talks to Mark.
  background_color: "#171a21"
features:
  bot_user:
    display_name: Mark Hub
    always_online: true
oauth_config:
  scopes:
    bot:
      - app_mentions:read
      - channels:history
      - groups:history
      - chat:write
      - im:history
      - im:read
      - im:write
      - users:read
    user:
      - channels:history
      - groups:history
      - im:history
      - im:read
      - mpim:history
      - search:read
      - chat:write
settings:
  event_subscriptions:
    request_url: ${base}/api/webhooks/slack/events
    bot_events:
      - app_mention
      - message.im
      - message.channels
      - message.groups
  interactivity:
    is_enabled: true
    request_url: ${base}/api/webhooks/slack/interactions
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
`;
}
