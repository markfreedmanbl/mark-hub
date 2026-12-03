/**
 * End-to-end through the real pipeline with fakes for Slack, Gmail, Calendar,
 * the LLM and the Notion store. Covers the Phase 1 acceptance criteria.
 */
import { describe, expect, it } from "vitest";
import { ingest } from "@/src/intake";
import { runPipeline } from "@/src/workflows/pipeline";
import { runTick } from "@/src/escalator/tick";
import { getStore } from "@/src/notion/store";
import { claudeCodeAdapter } from "@/src/sources/claude-code";
import { normaliseSlackEnvelope } from "@/src/sources/slack";
import { emailToEvent, classifyEmailNoise } from "@/src/sources/gmail";
import { calendarEventsToRawEvents } from "@/src/sources/calendar";
import { verifySlackSignature } from "@/src/slack/verify";
import { hmacSha256Hex } from "@/src/lib/hash";
import { setCalendarApi } from "@/src/google/calendar";
import { fakeCalendar, fakeMessenger, gmailMessage } from "./fakes";

const T0 = new Date("2026-12-03T15:00:00Z"); // 10:00 EST, inside the window
const NIGHT = new Date("2026-12-03T03:00:00Z"); // 22:00 EST previous evening

async function claudeStop(sessionId = "sess-1", at = T0) {
  const events = await claudeCodeAdapter.normalise({ event: "Stop", session_id: sessionId, cwd: "/Users/mark/code/acme", last_assistant_message_preview: "I finished the refactor. Shall I open the PR?", timestamp: at.toISOString() });
  const res = await ingest(events, at);
  for (const i of res.created) await runPipeline(i.id, at);
  return res;
}

describe("Phase 1 acceptance", () => {
  it("a Claude Code Stop event creates an awaiting item owned by the reminder worker", async () => {
    const res = await claudeStop();
    expect(res.created).toHaveLength(1);
    const item = await getStore().items.get(res.created[0]!.id);
    expect(item?.source).toBe("ClaudeCode");
    expect(item?.kind).toBe("claude_session");
    expect(item?.status).toBe("awaiting_mark");
    expect(item?.category).toBe("agent_waiting");
    expect(item?.ownerAgent).toBe("reminder");
    expect(item?.autonomy).toBe("L0");
    expect(fakeMessenger.sent).toHaveLength(0); // urgency 3 → no real-time ping
  });

  it("Mark is reminded after 30 min inside the window, not before, and at most per schedule", async () => {
    await claudeStop();
    await runTick(new Date(T0.getTime() + 20 * 60_000));
    expect(fakeMessenger.sent).toHaveLength(0);
    const r = await runTick(new Date(T0.getTime() + 31 * 60_000));
    expect(r.reminded).toHaveLength(1);
    expect(fakeMessenger.sent).toHaveLength(1);
    expect(fakeMessenger.sent[0]!.text).toMatch(/Waiting on you/);
    await runTick(new Date(T0.getTime() + 36 * 60_000));
    expect(fakeMessenger.sent).toHaveLength(1); // no double reminder
  });

  it("outside the operating window nothing pings; the item waits for the 06:00 digest", async () => {
    await claudeStop("sess-night", NIGHT);
    const r = await runTick(new Date(NIGHT.getTime() + 45 * 60_000)); // 22:45 EST
    expect(r.reminded).toHaveLength(0);
    expect(fakeMessenger.sent).toHaveLength(0);
    const morning = new Date("2026-12-03T11:01:00Z"); // 06:01 EST
    const r2 = await runTick(morning);
    expect(r2.digest?.slot).toBe("06:00");
    expect(fakeMessenger.sent).toHaveLength(1);
    expect(fakeMessenger.sent[0]!.text).toMatch(/Digest 06:00/);
    expect(fakeMessenger.sent[0]!.text).toMatch(/Claude Code in acme is waiting/);
    // Same slot is not sent twice.
    const r3 = await runTick(new Date("2026-12-03T11:30:00Z"));
    expect(r3.digest).toBeUndefined();
  });

  it("Mark's next prompt in that session resolves the item", async () => {
    const res = await claudeStop();
    const events = await claudeCodeAdapter.normalise({ event: "UserPromptSubmit", session_id: "sess-1", cwd: "/Users/mark/code/acme" });
    const r = await ingest(events, new Date(T0.getTime() + 5 * 60_000));
    expect(r.resolved.map((i) => i.id)).toEqual([res.created[0]!.id]);
    const item = await getStore().items.get(res.created[0]!.id);
    expect(item?.status).toBe("done");
    expect(item?.decision).toBe("auto_resolved");
    await runTick(new Date(T0.getTime() + 40 * 60_000));
    expect(fakeMessenger.sent).toHaveLength(0);
  });

  it("the 06:00 digest lists decisions, waiting agents and drafts with the right numbering", async () => {
    const store = getStore();
    await claudeStop("sess-a", NIGHT);
    // A Slack DM that needs a reply → drafter → draft ready.
    const dm = normaliseSlackEnvelope({ type: "event_callback", event: { type: "message", user: "UALICE", text: "Can you sign off the Q1 plan today?", ts: "1764770400.000100", channel: "D123", channel_type: "im" } }, "UMARK", NIGHT);
    const r1 = await ingest(dm, NIGHT);
    for (const i of r1.created) await runPipeline(i.id, NIGHT);
    // An FYI that must stay hub-only.
    const fyi = await store.items.create({ title: "FYI weekly numbers", source: "Slack", kind: "slack_mention", externalId: "Slack:C9:1", status: "awaiting_mark", ownerAgent: "none", autonomy: "L0", category: "fyi", urgency: 2 });
    expect(fakeMessenger.sent).toHaveLength(0);

    const r = await runTick(new Date("2026-12-03T11:00:30Z"));
    expect(r.digest?.slot).toBe("06:00");
    const digest = fakeMessenger.sent.at(-1)!;
    expect(digest.text).toMatch(/1\. /);
    expect(digest.text).toMatch(/2\. /);
    expect(digest.text).not.toMatch(/FYI weekly numbers/);
    const drafted = (await store.items.query({ status: "awaiting_mark" })).find((i) => i.externalId === "Slack:D123:1764770400.000100");
    expect(drafted?.draft).toBe("Thanks, I will come back to you tomorrow.");
    expect(drafted?.proposedAction?.kind).toBe("slack_reply");
    expect(drafted?.autonomy).toBe("L1");
    expect(fyi.id).toBeTruthy();
  });
});

describe("sources and intake", () => {
  it("dedupes by source + external id and links items in the same thread", async () => {
    const env1 = { type: "event_callback", event: { type: "message", user: "UBOB", text: "ping <@UMARK>", ts: "1.000", channel: "C1", channel_type: "channel" } };
    const env2 = { type: "event_callback", event: { type: "message", user: "UBOB", text: "<@UMARK> again", ts: "2.000", thread_ts: "1.000", channel: "C1", channel_type: "channel" } };
    const a = await ingest(normaliseSlackEnvelope(env1, "UMARK"), T0);
    const again = await ingest(normaliseSlackEnvelope(env1, "UMARK"), T0);
    const b = await ingest(normaliseSlackEnvelope(env2, "UMARK"), T0);
    expect(a.created).toHaveLength(1);
    expect(again.created).toHaveLength(0);
    expect(again.updated).toHaveLength(1);
    expect(b.created[0]!.relatedIds).toEqual([]); // relation is written after create; re-read
    const linked = await getStore().items.get(b.created[0]!.id);
    expect(linked?.relatedIds).toEqual([a.created[0]!.id]);
  });

  it("Mark replying in a thread resolves the waiting item", async () => {
    const env1 = { type: "event_callback", event: { type: "message", user: "UBOB", text: "<@UMARK> thoughts?", ts: "1.000", channel: "C1", channel_type: "channel" } };
    const reply = { type: "event_callback", event: { type: "message", user: "UMARK", text: "looks good", ts: "3.000", thread_ts: "1.000", channel: "C1", channel_type: "channel" } };
    const a = await ingest(normaliseSlackEnvelope(env1, "UMARK"), T0);
    const r = await ingest(normaliseSlackEnvelope(reply, "UMARK"), T0);
    expect(r.resolved.map((i) => i.id)).toEqual([a.created[0]!.id]);
  });

  it("ignores Slack messages from bots and edits, and channel chatter that does not mention Mark", () => {
    expect(normaliseSlackEnvelope({ type: "event_callback", event: { type: "message", bot_id: "B1", text: "<@UMARK>", ts: "1", channel: "C" } }, "UMARK")).toEqual([]);
    expect(normaliseSlackEnvelope({ type: "event_callback", event: { type: "message", subtype: "message_changed", user: "U2", text: "<@UMARK>", ts: "1", channel: "C" } }, "UMARK")).toEqual([]);
    expect(normaliseSlackEnvelope({ type: "event_callback", event: { type: "message", user: "U2", text: "lunch?", ts: "1", channel: "C", channel_type: "channel" } }, "UMARK")).toEqual([]);
  });

  it("Gmail: newsletters and notifications are ignored without an LLM call; real mail gets a same-day due", async () => {
    const newsletter = gmailMessage({ id: "n1", from: "News <news@substack.com>", subject: "Weekly", extraHeaders: { "List-Unsubscribe": "<mailto:x>" } });
    const promo = gmailMessage({ id: "p1", from: "Shop <hello@shop.com>", subject: "Sale", labelIds: ["INBOX", "CATEGORY_PROMOTIONS"] });
    const real = gmailMessage({ id: "r1", from: "Client <cto@client.com>", subject: "Can you review the SOW today?", snippet: "Need your sign-off" });
    expect(classifyEmailNoise(newsletter).noise).toBe(true);
    expect(classifyEmailNoise(promo).noise).toBe(true);
    expect(classifyEmailNoise(real).noise).toBe(false);
    const ev = emailToEvent(real, T0)!;
    expect(ev.preset?.due).toBe("2026-12-03T23:00:00.000Z"); // 18:00 EST
    const ignored = emailToEvent(newsletter, T0)!;
    expect(ignored.preset?.status).toBe("ignored");
    const res = await ingest([ev, ignored], T0);
    for (const i of res.created) await runPipeline(i.id, T0);
    const items = await getStore().items.query({});
    expect(items.find((i) => i.externalId === "Gmail:n1")?.status).toBe("ignored");
    const realItem = items.find((i) => i.externalId === "Gmail:r1");
    expect(realItem?.status).toBe("awaiting_mark");
    expect(realItem?.ownerAgent).toBe("drafter");
    expect(realItem?.draft).toBeTruthy();
  });

  it("Calendar: an invite starting in 30 min is urgency 5 and pings in real time; a far one goes to the digest", async () => {
    const soon = { id: "e1", status: "confirmed" as const, summary: "Client escalation", start: new Date(T0.getTime() + 30 * 60_000).toISOString(), end: new Date(T0.getTime() + 60 * 60_000).toISOString(), allDay: false, organizerEmail: "ceo@client.com", attendees: [{ email: "mark@example.com", self: true, responseStatus: "needsAction" as const }, { email: "ceo@client.com" }] };
    const later = { ...soon, id: "e2", summary: "Next week sync", start: new Date(T0.getTime() + 5 * 86400_000).toISOString(), end: new Date(T0.getTime() + 5 * 86400_000 + 3600_000).toISOString() };
    setCalendarApi(fakeCalendar([soon, later]));
    const events = calendarEventsToRawEvents([soon, later], T0, "mark@example.com");
    expect(events.find((e) => e.externalId === "e1:invite")?.preset?.urgency).toBe(5);
    expect(events.find((e) => e.externalId === "e2:invite")?.preset?.urgency).toBe(3);
    const res = await ingest(events, T0);
    for (const i of res.created) await runPipeline(i.id, T0);
    expect(fakeMessenger.sent).toHaveLength(1);
    expect(fakeMessenger.sent[0]!.text).toMatch(/Needs you now/);
    const e1 = (await getStore().items.findByExternalId("Calendar:e1:invite"))!;
    expect(e1.proposedAction?.kind).toBe("calendar_respond");
    expect(e1.autonomy).toBe("L1");
  });

  it("caps real-time pings at 3 per hour; overflow waits for the digest", async () => {
    const mk = (n: number) => ({ id: `u${n}`, status: "confirmed" as const, summary: `Urgent ${n}`, start: new Date(T0.getTime() + 20 * 60_000).toISOString(), end: new Date(T0.getTime() + 50 * 60_000).toISOString(), allDay: false, organizerEmail: "x@client.com", attendees: [{ email: "mark@example.com", self: true, responseStatus: "needsAction" as const }] });
    const events = calendarEventsToRawEvents([mk(1), mk(2), mk(3), mk(4), mk(5)], T0, "mark@example.com").filter((e) => e.kind === "calendar_invite");
    const res = await ingest(events, T0);
    for (const i of res.created) await runPipeline(i.id, T0);
    expect(fakeMessenger.sent).toHaveLength(3);
    expect((await getStore().items.query({ status: "awaiting_mark" })).length).toBe(5);
  });

  it("verifies Slack signatures and rejects replays", () => {
    const secret = "s3cret";
    const ts = String(Math.floor(T0.getTime() / 1000));
    const body = "payload=%7B%7D";
    const sig = `v0=${hmacSha256Hex(secret, `v0:${ts}:${body}`)}`;
    expect(verifySlackSignature(secret, body, ts, sig, T0)).toBe(true);
    expect(verifySlackSignature(secret, body + "x", ts, sig, T0)).toBe(false);
    expect(verifySlackSignature(secret, body, ts, sig, new Date(T0.getTime() + 10 * 60_000))).toBe(false);
  });
});
