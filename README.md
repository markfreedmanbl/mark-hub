# Mark Hub

Personal, single-user agent system for Mark Freedman. Watches Slack, Gmail, Notion, Google Calendar, Claude Code sessions and Popper runs; triages, drafts and reminds; interrupts Mark only for decisions.

**Hard rule:** nothing is sent, posted, replied, moved, deleted or modified outside Mark Hub's own Notion databases and Gmail drafts without Mark approving that specific action. The guard in `src/actions/guard.ts` is the single choke point; `src/actions/execute.ts` is the only code that performs external side effects.

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Decisions and open questions: [docs/DECISIONS.md](docs/DECISIONS.md)
- Setup (env vars, Slack manifest, Google Pub/Sub, Notion, Claude hooks, Vercel): [docs/SETUP.md](docs/SETUP.md)

```bash
pnpm install
pnpm test        # 54 tests: window logic, router rules, escalator thresholds, guard, command parser, end-to-end with fakes
pnpm typecheck
pnpm dev
```

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Source adapters (Slack, Gmail, Notion, Calendar, Claude Code; Popper client stubbed), intake, router, escalator, Reminder worker, Slack digests + real-time pings, Notion DBs, Claude Code hooks | **Done**, tested end to end with fakes |
| 2 | Drafter + Tasker + approval buttons + command parser (Slack text) | **Done** (Gmail drafts are real Gmail drafts; Slack drafts live on the Item) |
| 3 | Hub UI + voice | **Done** as a functional scaffold: inbox views, item detail with draft editing, rules, run log, push-to-talk voice with confirm step |
| 4 | Scheduler + Chaser + Popper client | Scaffolded: Scheduler proposes a default accept, Chaser parks items, Popper client behind an interface with TODOs |
| 5 | Learning loop | Weekly job writes Proposed rules (ignore sender, trust drafts, raise urgency); activation is manual |

Not yet verified against live services: the adapters are written to the Slack, Gmail, Calendar and Notion APIs but have only run against fakes in this environment.
