# Mark Hub: Architecture

Single-user agent system for Mark Freedman. Agents watch Mark's platforms, triage, draft and remind. Nothing leaves the system without Mark approving that specific action.

```
Sources ──► Intake ──► Router ──► Workers ──► Escalator ──► Mark
 (adapters)  (normalise, (rules +    (draft,     (thresholds,   (Slack DM,
              dedupe,     LLM)       remind,     window, digest) Hub, voice)
              link)                  task, ...)
                  │          │          │            │
                  └──────────┴──────────┴────────────┘
                         Notion Items DB (blackboard)
```

## 1. Principles

1. **Blackboard, not RPC.** Every agent reads and writes the Notion Items DB. No agent calls another. A worker picks up items by `Status` + `Owner Agent`. This makes every stage restartable and inspectable in Notion.
2. **One choke point for the outside world.** Every external side effect (Slack post, Gmail send, calendar response, Notion edits outside Mark Hub DBs) is executed only by `src/actions/execute.ts`, which calls `src/actions/guard.ts`. The guard rejects anything without a matching, fresh, Mark-issued approval. There is no code path around it: the Slack and Google clients used by workers expose only internal operations (DM Mark, create draft); the external operations live behind the guard.
3. **Queue outside the window.** Nothing pings Mark outside 06:00–18:00 America/New_York (env-configurable). Items keep flowing through intake, routing and drafting at any hour; only escalation is gated.
4. **Internal writes are free.** Writing to Mark Hub Notion DBs, creating Gmail drafts, creating Tasks, and DMing Mark via the bot need no approval (hard rule 2).
5. **Rules before LLM.** The Router applies Active rules from the Rules DB first. The LLM only fills what rules did not decide.

## 2. Runtime model (Vercel)

There is no long-running process. Work is triggered by:

| Trigger | Route | What it does |
|---|---|---|
| Slack Events API | `POST /api/webhooks/slack/events` | verify signature, ack in <3s, enqueue intake |
| Slack interactivity | `POST /api/webhooks/slack/interactions` | buttons: approve/edit/reject/snooze/open |
| Gmail Pub/Sub push | `POST /api/webhooks/gmail` | verify OIDC token, fetch history since last historyId, intake |
| Notion webhook | `POST /api/webhooks/notion` | verify signature, intake mentions/comments/assignments |
| Calendar push | `POST /api/webhooks/calendar` | verify channel token, sync events, intake |
| Claude Code hooks | `POST /api/ingest/claude-code` | shared secret; Stop/Notification create item, UserPromptSubmit resolves |
| Popper | `POST /api/popper/register` | register an invocationId to poll |
| Hub / voice | `POST /api/commands` | authenticated; parsed by the command parser |
| Cron tick (every 5 min) | `GET /api/cron/tick` | reminders, snooze wake-ups, polling fallbacks, digest-due check, ping budget |
| Cron daily | `GET /api/cron/renew-watches` | renew Gmail watch + Calendar channel |
| Cron weekly (Fri 16:00 NY) | `GET /api/cron/learn` | learning loop writes Proposed rules |

Every route authenticates: Vercel cron secret (`Authorization: Bearer $CRON_SECRET`), webhook signatures, the Claude hook shared secret, or the hub session.

### Pipeline runs (Vercel Workflow)

`src/workflows/process-item.ts` is a durable workflow: `route(itemId) → work(itemId) → escalate(itemId)`. Each step is idempotent against the Item's status so a retried step is harmless. Phase 2 adds `awaitApproval(itemId)` using a Workflow hook, so a run can pause for hours until Mark clicks Approve and then resume to execute the action through the guard. A plain `runPipeline()` function performs the same steps synchronously and is what the tests and the local dev path use.

### Digest scheduling

Vercel cron runs in UTC and cannot express a New York wall-clock time across DST. The 5-minute tick computes "is a digest slot due that has not been sent today" using luxon in `TIMEZONE`. The marker for "sent" is a Run Log entry (`Agent = digest`, `Outcome = sent`, slot label in Run ID). Same technique for the per-hour real-time ping budget and the once-per-hour error DM throttle. No fifth database is needed.

## 3. Data model (Notion)

Four private databases under `NOTION_PARENT_PAGE_ID`, created by `scripts/setup-notion.ts`. Full property lists are in `src/notion/schema.ts`. The Items DB is the blackboard; the others are Rules, Tasks and Run Log.

### Item status machine

```
new ──► routed ──► drafted ──► awaiting_mark ──► approved ──► done
 │        │                        │                 
 │        └──► ignored             ├──► rejected ──► done
 │                                 └──► snoozed ──► awaiting_mark (on wake)
 └──► done (auto-resolved: e.g. Claude session got a new prompt)
```

- `new`: created by Intake. Only the Router touches `new` items.
- `routed`: category, urgency, owner, autonomy, summary set. Owner worker picks it up.
- `drafted`: transitional; workers move straight to `awaiting_mark` once the Draft / Proposed Action (JSON) is on the item.
- `awaiting_mark`: needs Mark. The Escalator decides when he sees it.
- `approved` / `rejected`: Mark's decision is recorded in `Decision` (+ `Decision Note`). Approved actions execute through the guard and then move to `done`.
- `snoozed`: `Due` holds the wake time; the tick re-opens it.
- `ignored`: router or rule decided it is noise.
- `done`: terminal.

### Dedupe and linking

Intake builds `External ID` as `<source>:<stable id>` (Slack `channel:ts`, Gmail message id, Notion page/comment id, Calendar event id, Claude `session_id`, Popper `invocationId`). An existing item with the same External ID is updated, not duplicated. Items that share a thread key (Slack thread, Gmail thread, Calendar event, same person) are linked via the `Related` relation.

## 4. Stages

### Sources (`src/sources/*`)
One interface: `SourceAdapter { name; normalise(raw) => RawEvent[]; poll?() }`. Adapters never write to Notion; they return `RawEvent`s. Slack, Gmail, Notion, Calendar, Claude Code, Popper (client stubbed), claude.ai (disabled stub).

### Intake (`src/intake`)
`ingest(rawEvents)` → dedupe → create/update Items (`status = new`) → link related → start a pipeline run per new item.

### Router (`src/router`)
Inputs: the Item, Active rules. Output (structured, zod-validated): `category`, `urgency`, `owner_agent`, `autonomy`, `summary`. Deterministic rules first (`src/router/rules.ts`), then one LLM call (`src/router/llm.ts`, Haiku by default for classification, Sonnet for anything that writes a summary Mark will read). The LLM cannot grant L2 to an outbound action; `src/router/policy.ts` clamps autonomy after the LLM.

### Workers (`src/workers/*`)
Each worker is `{ name, handles(item), allowedActions, run(item) }`. Reminder (Phase 1). Drafter, Tasker (Phase 2). Scheduler, Chaser (Phase 4). A worker may only propose actions in its `allowedActions`; the command parser validates Mark's commands against the same list.

### Escalator (`src/escalator`)
Pure decision function `decide(item, now, context) → { channel: 'realtime' | 'digest' | 'hub_only', reason }`, using `src/config/thresholds.ts` and `src/config/window.ts`. Side effects (Slack DM, digest assembly) live in `src/escalator/deliver.ts`. Real-time pings are capped at 3 per rolling hour; overflow lands in the next digest.

### Surfaces
- **Slack bot DM** (`src/slack`): Block Kit messages with Approve / Edit / Reject / Snooze 1h / Snooze tomorrow / Open. Text replies go through the command parser.
- **Hub** (`app/(hub)`): inbox views, item detail with draft editing, rules review, run log. Google sign-in restricted to `HUB_ALLOWED_EMAIL`.
- **Voice** (`app/(hub)/voice`): Web Speech API → `/api/commands` → spoken + text confirmation; any external action requires a second "confirm".

### Command parser (`src/commands`)
`parse(text, context) → Command[]` (LLM-backed with a fast deterministic path for "approve 2, reject 4"). `validate(commands, items)` rejects any command whose action is not in the Item's worker `allowedActions`. Shared by Slack text, hub and voice.

### Learning loop (`src/learning`)
Every decision is logged on the Item. The Friday job aggregates decisions by sender, type and worker and writes **Proposed** rules to the Rules DB with `Evidence`. Rules only apply once Mark sets `Status = Active`.

## 5. Security

- Secrets only from env (`src/config/env.ts` validates with zod at startup).
- Slack: v0 signature with 5-minute replay window. Gmail Pub/Sub: Google OIDC token on the push request. Notion: `X-Notion-Signature` HMAC. Calendar: channel token. Claude hooks: `X-Hook-Secret`. Cron: `CRON_SECRET`. Hub: Auth.js session, email allowlist.
- Guard (`src/actions/guard.ts`): an external action executes only with an `Approval` whose `actionHash` matches the hash of the exact action payload, issued by Mark, less than 24h old, not previously consumed.
- Slack user token is read-only everywhere except `executeAction`, which posts an approved reply as Mark (DECISIONS.md #23).

## 6. Repo map

```
app/                 Next.js App Router: hub pages + API routes
src/sources/         adapters (slack, gmail, notion, calendar, claude-code, popper, claude-ai)
src/intake/          normalise → Item, dedupe, link
src/router/          rules, llm, policy
src/workers/         reminder (P1), drafter, tasker (P2), scheduler, chaser (P4)
src/escalator/       decide, deliver, digest
src/actions/         guard + executors (the only path to external side effects)
src/commands/        parser + validator (Slack text, hub, voice)
src/learning/        decision log + weekly proposals
src/notion/          client, schema, repositories (items, rules, tasks, runlog)
src/slack/           client, blocks, verify
src/google/          oauth, gmail, calendar
src/config/          env, thresholds, window, models
src/workflows/       Vercel Workflow definitions
src/lib/             logger, hashing, time helpers
scripts/             setup-notion, install-claude-hooks, print-slack-manifest
tests/               unit + integration (fakes for Notion, Slack, Gmail)
docs/                SETUP.md, DECISIONS.md, ARCHITECTURE.md
```
