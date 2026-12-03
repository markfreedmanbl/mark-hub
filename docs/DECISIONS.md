# Decisions

Choices the spec left open, with the option taken and why. Each is reversible unless marked.

## Stack and tooling

1. **Package manager: pnpm.** Fast, lockfile deterministic, supported by Vercel out of the box.
2. **Versions pinned at scaffold time:** Next 16.5, React 19.3, `ai` 7.0, `workflow` 5.8, `@notionhq/client` 5.34, `@slack/web-api` 8.5, `googleapis` 190, zod 4, TypeScript 5.9 (not TypeScript 7, which Next does not yet officially support). Vitest 5 for tests.
3. **Slack: raw Web API, not Bolt.** Bolt's HTTP receiver expects to own the server; in Next.js route handlers it adds adapter code without benefit. Signature verification is 20 lines and lives in `src/slack/verify.ts`.
4. **Hub auth: Auth.js v5 (`next-auth@beta`) with Google provider** and a hard allowlist on `HUB_ALLOWED_EMAIL`. Any other Google account is rejected at sign-in, not just hidden.
5. **Styling: plain CSS, no Tailwind.** The hub is a handful of pages for one user; a design system is overhead. Brainlabs `bl-brand` is not applied because this is a personal tool, not client or company-facing work.
6. **Google access: one OAuth refresh token for Mark's Google account** covering Gmail (`gmail.readonly`, `gmail.compose`) and Calendar (`calendar.events`) scopes. `gmail.compose` is needed to create drafts; it also permits sending, which the guard prevents. Documented in SETUP.md.
7. **Models via Vercel AI Gateway:** `anthropic/claude-sonnet-5-5` for routing summaries and drafts, `anthropic/claude-haiku-5-5` for classification. Overridable with `MODEL_ROUTER`, `MODEL_DRAFT`, `MODEL_CLASSIFY`. The spec said Sonnet/Haiku; these are the current generation of each. Calls use the AI SDK (`generateText` with structured `output`) because the spec asked for the AI SDK and the Gateway rather than the Anthropic SDK directly.

## Runtime

8. **No fifth "state" database.** Ephemeral system state (digest sent markers, real-time ping budget, error DM throttle, Gmail `historyId`, Calendar sync tokens) is stored as Run Log entries with a distinctive `Agent` value (`system`). Keeps the Notion schema exactly as specified; queries are cheap because they filter on `Agent` + `Started`.
9. **Digests via a 5-minute tick, not three UTC cron lines.** Vercel cron is UTC and cannot follow New York DST. The tick checks New York wall-clock against `DIGEST_TIMES` and sends a slot at most once per day. Sub-daily cron requires Vercel Pro; documented.
10. **Vercel Workflow is used for the per-item pipeline and (Phase 2) approval pauses.** A synchronous `runPipeline()` function performs the same steps for tests and local development. If the `workflow` build plugin causes trouble on a given deploy, the synchronous path still works from `after()` in route handlers.
11. **Slack "waiting on Mark" detection** combines bot Events API (`app_mention`, `message.im`, `message.channels` in channels the bot is in) with user-token reads on each tick: `conversations.list types=im` + `conversations.history` for Mark's DMs, and `search.messages` with `<@MARK>` for mentions in channels the bot is not in. An item is "waiting" when the last message in the DM or thread is not from Mark and is older than the threshold (2h). Scopes are minimal and listed in the manifest.
12. **Gmail triage happens in two steps:** a cheap deterministic pre-filter (list-unsubscribe header, `noreply`/`notifications@` senders, Gmail `CATEGORY_PROMOTIONS`/`CATEGORY_UPDATES`/`CATEGORY_FORUMS` labels) marks newsletters and notifications as `ignore` without an LLM call; only the rest goes to the Router.
13. **Claude Code hooks exit 0 always** and time out after 3 seconds, so a hub outage never blocks Mark's sessions. The `Notification` hook also fires on permission prompts, which is exactly the "waiting on Mark" case.
14. **Claude session auto-resolve:** `UserPromptSubmit` resolves any open `claude_session` item with the same `session_id` by setting `Status = done` and `Decision = auto_resolved`. A later Stop creates a fresh item (new External ID suffix: `claude:<session_id>:<stop timestamp>`), with `Related` linking to the previous one.
15. **Reminder cadence is per item, tracked in `Last Reminded` + `Reminder Count`.** Claude: 30 min, then 2 h, then digest only. Popper: 15 min for `input_required`, 60 min for completed-unacknowledged. Elapsed time is measured from `Created`. Pings are suppressed outside the window. **A digest that lists a waiting agent counts as one reminder stage** (it sets `Last Reminded` and bumps `Reminder Count`), so an overnight Claude session gets the 06:00 digest, then one ping at the 2 h stage if still waiting, then digests only. Nobody gets a separate ping for something they just read in a digest.
16. **Snooze is `Status = snoozed` with `Due` as the wake time.** "Snooze tomorrow" wakes at the next `WINDOW_START`.
17. **Approval record = hash of the exact action payload.** `src/actions/guard.ts` recomputes `sha256(itemId + action JSON)` at execution time and refuses if the stored approval hash differs (e.g. draft edited after approval), is older than 24 h, or already consumed. Edited drafts therefore require a fresh approval. This is deliberate and not configurable.
18. **Urgency 5 definition:** sender matches an `exec` or `client_escalation` rule, or a Calendar invite/conflict for a meeting starting within 60 minutes. The Router LLM may propose 5, but only rules or the calendar time check can confirm it. Over-pinging is the failure mode to avoid.
19. **Errors DM Mark at most once per hour**, aggregated: the DM includes the count of suppressed errors since the last one. Everything is in the Run Log regardless.
20. **Popper client is behind `PopperClient` interface** with an in-memory fake; the real HTTP client is a TODO with env placeholders. Registration endpoint is live so runs can be registered now and polled once credentials arrive.
21. **claude.ai chats adapter is disabled** and documented: there is no API. The stub exists so the source enum and hub filters already include it.
22. **Items DB has two properties beyond the spec:** `Kind` (select: slack_dm, email, calendar_invite, claude_session, …) and `Context` (rich text JSON: sender, thread key, body excerpt, source metadata). Without them every worker would have to re-fetch the source message. Everything else matches the spec exactly.
23. **Approved Slack replies are posted as Mark** via the user token (`chat:write` user scope), because a reply from the bot in someone else's DM is impossible and a reply "from Mark Hub" in a thread is not what the other person expects. It only ever happens inside `executeAction` after the guard passes. Remove the scope to opt out; approving a Slack draft then fails with a clear message.
24. **Missed digest slots are sent for up to 90 minutes** after their time (`DIGEST_GRACE_MINUTES`), then skipped; the next slot carries everything. Avoids a "06:00 digest" arriving at 10:20 after an outage.
25. **Digest numbering is remembered** (`digest.lastOrder` system value) so "approve 2" in Slack or by voice refers to the latest digest. Numbers in the digest run across sections.
26. **Voice confirmation** is enforced server-side: `/api/commands` with `source: "voice"` returns `needsConfirm` for any external action until the client re-sends with `confirmed: true`, which the hub only does after Mark says or taps "confirm". Slack buttons use Slack's own confirm dialog; the hub uses a browser confirm.

## Open questions for Mark (defaults chosen so Phase 1 ships)

| # | Question | Default taken |
|---|---|---|
| A | Who counts as "exec" and "client escalation" for urgency 5? | Empty `EXEC_SENDERS` list in `src/config/thresholds.ts`; add emails or Slack IDs. Until set, urgency 5 only triggers on <60 min meetings. |
| B | Should the bot read channels Mark is in, or only DMs, mentions and threads he participates in? | DMs, mentions and threads he has posted in. Channel firehose is off. |
| C | Which Google account(s)? Brainlabs Workspace only, or personal too? | One account (`GOOGLE_REFRESH_TOKEN`). A second account would be a second adapter instance. |
| D | Digest time for the evening: 17:30 as specified, even though the window ends at 18:00 by default? | Yes, 17:30. Change `DIGEST_TIMES`. |
| E | Should "Open" buttons deep-link to the hub or the source? | Both: Open → source link; the digest header links to the hub view. |
| F | Should Tasks created by the Tasker also mirror into an existing personal Tasks DB? | No. The hub has its own Tasks DB (spec). Mirroring is a TODO. |
