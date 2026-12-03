# Mark Hub: Setup

Everything needed to run Mark Hub on Vercel. Allow about an hour the first time; most of it is creating apps in Slack, Google Cloud and Notion.

## 0. Prerequisites

- Node 20+, pnpm 10 (`corepack enable`)
- A Vercel account (Pro, because the tick cron runs every 5 minutes; Hobby allows daily crons only)
- Admin access to create a Slack app in the Brainlabs workspace
- A Google Cloud project you can create OAuth clients and Pub/Sub topics in
- A Notion workspace where you can create an internal integration

```bash
git clone <this repo> && cd mark-hub
pnpm install
cp .env.example .env.local
```

## 1. Environment variables

| Variable | Required | What it is |
|---|---|---|
| `AI_GATEWAY_API_KEY` | yes | Vercel AI Gateway key (Vercel dashboard → AI Gateway → API keys). On Vercel the Gateway can also authenticate with OIDC; locally you need the key. |
| `MODEL_ROUTER` / `MODEL_DRAFT` / `MODEL_CLASSIFY` | no | Gateway model ids. Defaults: `anthropic/claude-sonnet-5-5`, `anthropic/claude-sonnet-5-5`, `anthropic/claude-haiku-5-5`. |
| `NOTION_TOKEN` | yes | Internal integration secret (step 4). |
| `NOTION_PARENT_PAGE_ID` | yes | Page the four databases are created under (step 4). |
| `NOTION_ITEMS_DS_ID`, `NOTION_RULES_DS_ID`, `NOTION_TASKS_DS_ID`, `NOTION_RUNLOG_DS_ID` | yes | Data source ids printed by `pnpm setup:notion`. |
| `NOTION_WEBHOOK_SECRET` | for Notion webhooks | Verification token Notion sends on subscription (step 4c). |
| `MARK_NOTION_USER_ID` | recommended | Mark's Notion user id, so mentions and assignments are detected (step 4d). |
| `SLACK_BOT_TOKEN` | yes | `xoxb-…` from the Slack app (step 2). |
| `SLACK_USER_TOKEN` | yes | `xoxp-…` user token for Mark (step 2). Read-only use, plus posting approved replies as Mark. |
| `SLACK_SIGNING_SECRET` | yes | Slack app → Basic Information. |
| `MARK_SLACK_USER_ID` | yes | Mark's member id (Slack profile → ⋯ → Copy member ID). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | OAuth client (step 3a). Used for Gmail, Calendar and hub sign-in. |
| `GOOGLE_REFRESH_TOKEN` | yes | Long-lived token for Mark's account (step 3b). |
| `GMAIL_PUBSUB_TOPIC` | for Gmail push | `projects/<project>/topics/mark-hub-gmail` (step 3c). |
| `GMAIL_PUBSUB_AUDIENCE` | for Gmail push | The push endpoint URL; used to verify Google's OIDC token. |
| `CALENDAR_CHANNEL_TOKEN` | for Calendar push | Any long random string; Google echoes it on every notification. |
| `HUB_ALLOWED_EMAIL` | yes | Mark's Google email. The only account allowed into the hub and the address used to detect his own replies. |
| `AUTH_SECRET` | yes | `openssl rand -base64 32` for Auth.js session cookies. |
| `APP_URL` | yes | Public URL, e.g. `https://mark-hub.vercel.app`. |
| `CLAUDE_HOOK_SECRET` | yes | `openssl rand -hex 32`. Shared secret for Claude Code hooks and `/api/popper/register`. |
| `POPPER_BASE_URL`, `POPPER_API_KEY`, `POPPER_ENABLED` | later | Placeholders; set `POPPER_ENABLED=true` once the client is implemented. |
| `CRON_SECRET` | yes | `openssl rand -hex 32`. Vercel sends it as `Authorization: Bearer` on cron calls. |
| `TIMEZONE`, `WINDOW_START`, `WINDOW_END` | no | Defaults `America/New_York`, `06:00`, `18:00`. |
| `DIGEST_TIMES` | no | Default `06:00,12:00,17:30`. |
| `LOG_LEVEL` | no | `debug` / `info` / `warn` / `error`. |

Secrets live only in Vercel environment variables (or `.env.local` locally, which is git-ignored).

## 2. Slack app

1. https://api.slack.com/apps → Create New App → **From a manifest** → pick the workspace → paste the YAML below (also `pnpm slack:manifest`). Replace the URL with your deployment.
2. Install to workspace. Copy **Bot User OAuth Token** → `SLACK_BOT_TOKEN`, **User OAuth Token** → `SLACK_USER_TOKEN` (this is Mark's token, so Mark must do the install). **Signing Secret** → `SLACK_SIGNING_SECRET`.
3. Deploy once (step 6) before enabling events: Slack verifies the request URL on save.
4. DM the bot "help" to check the round trip.

```yaml
display_information:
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
      - app_mentions:read     # mentions of the bot
      - channels:history      # messages in public channels the bot is added to (mentions of Mark)
      - groups:history        # same for private channels the bot is added to
      - chat:write            # DM Mark
      - im:history            # read Mark's DMs to the bot (text commands)
      - im:read
      - im:write              # open the DM with Mark
      - users:read
    user:
      - channels:history      # user-token reads for "is someone waiting on Mark"
      - groups:history
      - im:history
      - im:read
      - mpim:history
      - search:read           # search.messages for <@Mark> mentions
      - chat:write            # ONLY after an explicit approval: post Mark's approved reply as Mark
settings:
  event_subscriptions:
    request_url: https://YOUR-DEPLOYMENT.vercel.app/api/webhooks/slack/events
    bot_events:
      - app_mention
      - message.im
      - message.channels
      - message.groups
  interactivity:
    is_enabled: true
    request_url: https://YOUR-DEPLOYMENT.vercel.app/api/webhooks/slack/interactions
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
```

Why these scopes: the bot can only see channels it is in, so Mark's DMs with other people and mentions elsewhere are found with the user token on each tick (`conversations.list`, `conversations.history`, `search.messages`). If you would rather not grant `chat:write` on the user token, remove it; approving a Slack draft will then fail with a clear message and Mark can paste the draft himself.

## 3. Google Cloud (Gmail, Calendar, hub sign-in)

### 3a. OAuth client
1. Console → APIs & Services → enable **Gmail API**, **Google Calendar API**, **Cloud Pub/Sub API**.
2. OAuth consent screen: Internal (Workspace) is simplest. Scopes: `gmail.readonly`, `gmail.compose`, `calendar.events`, `openid`, `email`, `profile`.
3. Credentials → Create OAuth client → **Web application**. Authorised redirect URIs:
   - `https://YOUR-DEPLOYMENT.vercel.app/api/auth/callback/google` (hub sign-in)
   - `http://localhost:3000/api/auth/callback/google` (local)
   - `https://developers.google.com/oauthplayground` (to mint the refresh token)
4. Copy client id/secret → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

### 3b. Refresh token for Mark's account
1. https://developers.google.com/oauthplayground → ⚙ → "Use your own OAuth credentials" → paste id/secret.
2. Select scopes: `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/gmail.compose`, `https://www.googleapis.com/auth/calendar.events`.
3. Authorise as Mark → Exchange authorization code for tokens → copy **Refresh token** → `GOOGLE_REFRESH_TOKEN`.
   `gmail.compose` is needed to create drafts. It technically allows sending; the guard is what prevents that.

### 3c. Gmail push (Pub/Sub)
```bash
gcloud pubsub topics create mark-hub-gmail
# Gmail must be allowed to publish to the topic
gcloud pubsub topics add-iam-policy-binding mark-hub-gmail \
  --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher
# A service account that signs the push requests (any name)
gcloud iam service-accounts create mark-hub-push
gcloud pubsub subscriptions create mark-hub-gmail-push --topic=mark-hub-gmail \
  --push-endpoint=https://YOUR-DEPLOYMENT.vercel.app/api/webhooks/gmail \
  --push-auth-service-account=mark-hub-push@<project>.iam.gserviceaccount.com \
  --push-auth-token-audience=https://YOUR-DEPLOYMENT.vercel.app/api/webhooks/gmail
```
Set `GMAIL_PUBSUB_TOPIC=projects/<project>/topics/mark-hub-gmail` and `GMAIL_PUBSUB_AUDIENCE` to the endpoint URL. The daily cron (`/api/cron/renew-watches`) calls `users.watch`, which expires every 7 days; run it once by hand after deploying:
```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-DEPLOYMENT.vercel.app/api/cron/renew-watches
```

### 3d. Calendar push
Set `CALENDAR_CHANNEL_TOKEN` to a random string. The same daily cron creates the watch channel pointing at `/api/webhooks/calendar`. The 5-minute tick also polls, so Calendar works even without push.

## 4. Notion

### 4a. Integration
Settings → Connections → Develop or manage integrations → New internal integration "Mark Hub". Capabilities: read, update, insert content; read comments; read user information (for mention detection). Copy the secret → `NOTION_TOKEN`.

### 4b. Parent page and databases
Create a private page "Mark Hub" and connect the integration to it (⋯ → Connections). Copy the page id from the URL → `NOTION_PARENT_PAGE_ID`. Then:
```bash
pnpm setup:notion
```
It creates **Items**, **Rules**, **Tasks** and **Run Log** and prints the four `NOTION_*_DS_ID` values. Re-running reuses existing databases.

### 4c. Webhooks (mentions, comments, assignments)
Integration settings → Webhooks → Subscribe: URL `https://YOUR-DEPLOYMENT.vercel.app/api/webhooks/notion`, events `comment.created`, `page.properties_updated`. Notion posts a `verification_token` to the URL first; find it in the Vercel function logs (logged as a warning) and set `NOTION_WEBHOOK_SECRET`. The tick also polls recently edited pages for assignments as a fallback.

### 4d. Mark's user id
```bash
curl -s https://api.notion.com/v1/users -H "Authorization: Bearer $NOTION_TOKEN" -H "Notion-Version: 2025-09-03" | jq '.results[] | select(.type=="person") | {id,name,email:.person.email}'
```
Set `MARK_NOTION_USER_ID`.

## 5. Claude Code hooks

On Mark's machine (where Claude Code runs):
```bash
MARK_HUB_URL=https://YOUR-DEPLOYMENT.vercel.app CLAUDE_HOOK_SECRET=<same as Vercel> pnpm install:claude-hooks
```
This writes `~/.claude/hooks/mark-hub-hook.mjs`, `~/.claude/mark-hub.env` (chmod 600) and merges three hooks into `~/.claude/settings.json`:

```json
{
  "hooks": {
    "Stop":             [{ "matcher": "", "hooks": [{ "type": "command", "command": "node \"~/.claude/hooks/mark-hub-hook.mjs\"", "timeout": 5 }] }],
    "Notification":     [{ "matcher": "", "hooks": [{ "type": "command", "command": "node \"~/.claude/hooks/mark-hub-hook.mjs\"", "timeout": 5 }] }],
    "UserPromptSubmit": [{ "matcher": "", "hooks": [{ "type": "command", "command": "node \"~/.claude/hooks/mark-hub-hook.mjs\"", "timeout": 5 }] }]
  }
}
```
Stop and Notification create an Item (`claude_session`, awaiting Mark, with the last assistant message preview read from the transcript). UserPromptSubmit resolves it. The hook always exits 0 and gives up after 3 seconds. Test it:
```bash
echo '{"session_id":"test","cwd":"/tmp/demo","hook_event_name":"Stop"}' | node ~/.claude/hooks/mark-hub-hook.mjs
```
An item titled "Claude Code waiting (demo)" should appear in the hub.

## 6. Vercel deploy

1. Import the repo in Vercel (framework: Next.js, package manager: pnpm). Enable **Workflow** for the project (Vercel dashboard → project → Workflow) so durable runs work; without it the pipeline runs inline inside the request, which also works.
2. Add every variable from section 1 to Production (and Preview if you use it).
3. Deploy. `vercel.json` registers three crons:
   - `*/5 * * * *` → `/api/cron/tick` (polls, reminders, snooze wake-ups, digests)
   - `17 4 * * *` → `/api/cron/renew-watches`
   - `0 20,21 * * 5` → `/api/cron/learn` (runs only on the firing that is 16:xx New York time)
4. Run the Notion setup and watch renewal once by hand (sections 4b, 3c). Then paste the Slack manifest URLs and save (Slack verifies them).
5. Open `APP_URL`, sign in with the allowed Google account. The first digest arrives at the next slot inside the window.

### Local development
```bash
pnpm dev           # http://localhost:3000; without Notion ids it uses an in-memory store
HUB_DEMO=1 pnpm dev  # same, plus sample items/rules/log and no sign-in (never active in production)
pnpm test          # unit + integration tests with fakes
pnpm typecheck
```
Expose localhost with `vercel dev --listen` or a tunnel if you want real webhooks locally. `WORKFLOW_DISABLED=1` forces the inline pipeline.

## 7. Operating it

- **Slack DM** is the main surface: digests at 06:00, 12:00, 17:30; urgency-5 pings in real time (max 3/hour). Buttons: Approve / Edit / Reject / Snooze 1h / Snooze tomorrow / Open. Text works too: `approve 2, reject 4, snooze 5 till 3pm, draft reply to 1 saying no`, `list drafts`, `help`.
- **Hub**: Needs me / Agents / Drafts / FYI / Snoozed, item detail with draft editing, Rules (activate proposals), Runs (log), Voice (push-to-talk; external actions ask for "confirm").
- **Popper**: register a run with `curl -X POST $APP_URL/api/popper/register -H "x-hook-secret: $CLAUDE_HOOK_SECRET" -d '{"invocationId":"...","label":"nightly report"}'`. The real client is a Phase 4 TODO; today a fake returns `unknown`.
- **Errors** DM Mark at most once per hour, inside the window; everything is in the Run Log.
