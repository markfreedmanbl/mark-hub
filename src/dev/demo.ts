/**
 * Demo mode: `HUB_DEMO=1 pnpm dev`. Never active in production.
 * - Hub sign-in is skipped (isDemo()).
 * - The in-memory store is seeded with realistic sample items, rules and run log rows
 *   so every hub view has something to show without any credentials.
 * All names, companies and messages below are invented.
 */
import type { Store } from "@/src/notion/store";

export function isDemo(): boolean {
  return process.env.HUB_DEMO === "1" && process.env.NODE_ENV !== "production";
}

const minsAgo = (m: number, now: Date) => new Date(now.getTime() - m * 60_000).toISOString();
const inMins = (m: number, now: Date) => new Date(now.getTime() + m * 60_000).toISOString();

export async function seedDemo(store: Store, now = new Date()): Promise<void> {
  if ((await store.items.listOpen()).length) return; // already seeded

  await store.items.create({
    title: "Priya Nair (Helios Retail): Q1 budget reallocation sign-off",
    source: "Gmail", kind: "email", externalId: "demo:gmail:1", link: "https://mail.google.com/mail/u/0/#inbox/demo1",
    category: "decision", urgency: 5, status: "awaiting_mark", ownerAgent: "drafter", autonomy: "L1",
    summary: "Priya needs a yes/no on moving $40k from Display to Retail Media before Thursday's client call.",
    draft: "Hi Priya,\n\nYes, go ahead with the $40k move from Display into Retail Media for Q1. Please keep the Display remarketing line intact and send me the updated pacing sheet before Thursday.\n\nThanks,\nMark",
    proposedAction: { kind: "gmail_send_draft", draftId: "r-demo-1", threadId: "t-demo-1" },
    created: minsAgo(42, now), due: inMins(60 * 20, now),
    context: { from: "Priya Nair", fromId: "priya@example.com", threadKey: "t-demo-1", body: "Mark, we need your sign-off on the Q1 reallocation before Thursday. Proposal attached." },
  });
  await store.items.create({
    title: "Slack DM from Tom Okafor",
    source: "Slack", kind: "slack_dm", externalId: "demo:slack:1", link: "https://slack.com/app_redirect?channel=D0DEMO",
    category: "reply_needed", urgency: 4, status: "awaiting_mark", ownerAgent: "drafter", autonomy: "L1",
    summary: "Tom asks whether he can share the Atlas pitch deck with the prospect's procurement team today.",
    draft: "Yes, share it, but strip the pricing appendix first. Procurement can have the full version after the Friday call.",
    proposedAction: { kind: "slack_reply", channel: "D0DEMO", text: "Yes, share it, but strip the pricing appendix first. Procurement can have the full version after the Friday call." },
    created: minsAgo(95, now),
    context: { from: "Tom Okafor", fromId: "U0TOM", threadKey: "D0DEMO", body: "Can I send the Atlas deck to their procurement team today or do you want to look first?" },
  });
  await store.items.create({
    title: "Invite: Meridian Foods weekly performance review",
    source: "Calendar", kind: "calendar_invite", externalId: "demo:cal:1", link: "https://calendar.google.com/calendar/u/0/r/eventedit/demo",
    category: "decision", urgency: 3, status: "awaiting_mark", ownerAgent: "scheduler", autonomy: "L1",
    summary: "New recurring Tuesday 14:00 invite from Dana Whitfield. Clashes with your focus block.",
    proposedAction: { kind: "calendar_respond", eventId: "evt-demo-1", response: "tentative" },
    created: minsAgo(130, now), due: inMins(60 * 26, now),
    context: { from: "Dana Whitfield", fromId: "dana@example.com", meta: { start: inMins(60 * 26, now) } },
  });
  await store.items.create({
    title: "Claude Code waiting (mark-hub)",
    source: "ClaudeCode", kind: "claude_session", externalId: "demo:claude:1",
    category: "agent_waiting", urgency: 3, status: "awaiting_mark", ownerAgent: "reminder", autonomy: "L0",
    summary: "Session in ~/code/mark-hub stopped 38 min ago: \"Tests pass. Should I also add the Popper client now or leave it as a stub?\"",
    proposedAction: { kind: "none" },
    created: minsAgo(38, now), lastReminded: minsAgo(8, now),
    context: { from: "Claude Code", meta: { cwd: "/Users/mark/code/mark-hub", sessionId: "sess-demo" } },
  });
  await store.items.create({
    title: "Popper run: nightly SEO crawl (Helios)",
    source: "Popper", kind: "popper_run", externalId: "demo:popper:1",
    category: "agent_waiting", urgency: 4, status: "awaiting_mark", ownerAgent: "reminder", autonomy: "L0",
    summary: "Run needs input: crawl hit a login wall on the staging domain. Provide credentials or skip the section.",
    proposedAction: { kind: "none" },
    created: minsAgo(22, now),
    context: { from: "Popper", meta: { invocationId: "inv-demo-1", state: "input_required" } },
  });
  await store.items.create({
    title: "Notion comment on \"2026 Planning\"",
    source: "Notion", kind: "notion_comment", externalId: "demo:notion:1", link: "https://www.notion.so/demo",
    category: "reply_needed", urgency: 2, status: "awaiting_mark", ownerAgent: "drafter", autonomy: "L1",
    summary: "Lena Marsh asks which of the three hiring scenarios to carry into the board pack.",
    draft: "Scenario B. It is the only one that holds margin above 22% without the Q3 freeze.",
    proposedAction: { kind: "notify_mark", text: "Reply on Notion page" },
    created: minsAgo(200, now),
    context: { from: "Lena Marsh", body: "@Mark which scenario goes in the board pack, A, B or C?" },
  });
  await store.items.create({
    title: "Weekly agency newsletter: platform updates",
    source: "Gmail", kind: "email", externalId: "demo:gmail:2",
    category: "fyi", urgency: 1, status: "awaiting_mark", ownerAgent: "none", autonomy: "L2",
    summary: "Industry newsletter. Two items worth a skim: new conversion-lift API and a measurement deprecation in March.",
    proposedAction: { kind: "none" },
    created: minsAgo(300, now),
    context: { from: "Industry Weekly", fromId: "news@example.com" },
  });
  await store.items.create({
    title: "Thread in #client-helios: launch timeline",
    source: "Slack", kind: "slack_thread", externalId: "demo:slack:2",
    category: "fyi", urgency: 2, status: "awaiting_mark", ownerAgent: "none", autonomy: "L2",
    summary: "Team agreed to move the Helios launch to the 14th. No action for you; Tom owns the client comms.",
    proposedAction: { kind: "none" },
    created: minsAgo(400, now),
    context: { from: "Tom Okafor", threadKey: "C0HELIOS:1700000000.0001" },
  });
  await store.items.create({
    title: "Rahul Desai: speaking slot at the measurement summit",
    source: "Gmail", kind: "email", externalId: "demo:gmail:3",
    category: "decision", urgency: 2, status: "snoozed", ownerAgent: "drafter", autonomy: "L1",
    summary: "Rahul offers a 20-minute slot in April. You snoozed this until tomorrow 06:00.",
    draft: "Hi Rahul, thanks for thinking of me. Let me confirm by the end of the week once I have the April travel settled.",
    proposedAction: { kind: "gmail_send_draft", draftId: "r-demo-3" },
    created: minsAgo(60 * 30, now), due: inMins(60 * 14, now),
    context: { from: "Rahul Desai", fromId: "rahul@example.com" },
  });

  await store.rules.create({
    name: "Ignore calendar auto-replies",
    condition: { source: "Gmail", titleContains: ["Accepted:", "Declined:", "Tentatively Accepted:"] },
    effect: { ignore: true, note: "calendar response" },
    status: "Active",
  });
  await store.rules.create({
    name: "Priya Nair is a client lead: never below urgency 4",
    condition: { from: "priya@example.com" },
    effect: { urgency: 4, note: "client lead" },
    status: "Active",
  });
  await store.rules.create({
    name: "Trust drafts to Tom Okafor",
    condition: { source: "Slack", from: "U0TOM" },
    effect: { autonomy: "L1", note: "you approved 9 of the last 9 drafts to Tom unchanged" },
    status: "Proposed",
    evidence: "9/9 approved_unchanged in the last 14 days",
  });
  await store.rules.create({
    name: "Industry Weekly is FYI only",
    condition: { from: "news@example.com" },
    effect: { category: "fyi", urgency: 1 },
    status: "Proposed",
    evidence: "ignored 6 of 6 in the last 30 days",
  });

  const runs: Array<[number, string, string, string?]> = [
    [2, "tick", "ok: polled 4 sources, 0 new, 1 reminder sent"],
    [7, "reminder", "ok: pinged Claude Code waiting (mark-hub), stage 1"],
    [22, "router", "ok: Popper run → agent_waiting u4 reminder L0"],
    [41, "drafter", "ok: Gmail draft r-demo-1 created"],
    [42, "router", "ok: Priya Nair email → decision u5 drafter L1 (rule: client lead)"],
    [95, "drafter", "ok: Slack draft for Tom Okafor"],
    [130, "scheduler", "ok: proposed tentative for Meridian invite (clash with focus block)"],
    [180, "gmail.poll", "error: 429 rate limited, retried next tick", "Rate limit exceeded"],
    [360, "digest", "ok: sent 12:00 digest, 6 items"],
  ];
  for (const [m, agent, outcome, error] of runs) {
    await store.runLog.record({ runId: `run-${m}`, agent, started: minsAgo(m + 1, now), finished: minsAgo(m, now), outcome, error });
  }
}
