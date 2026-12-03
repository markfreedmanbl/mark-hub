import type { Llm } from "@/src/lib/llm";
import type { MarkMessenger } from "@/src/slack/client";
import type { Executors } from "@/src/actions/execute";
import type { GmailApi, GmailMessage } from "@/src/google/gmail";
import type { CalendarApi, CalendarEvent } from "@/src/google/calendar";

/** Deterministic LLM: classification by keyword, drafts echo a canned reply. */
export function fakeLlm(overrides: Partial<Llm> = {}): Llm {
  return {
    async object({ prompt, name }) {
      if (name === "commands") return { object: { commands: [], unparsed: prompt } as never, tokens: 1 };
      const p = prompt.toLowerCase();
      const category = p.includes("newsletter") ? "ignore" : p.includes("urgent") || p.includes("?") || p.includes("can you") ? "reply_needed" : p.includes("fyi") ? "fyi" : "decision";
      const urgency = p.includes("urgent") ? 5 : p.includes("today") ? 4 : 3;
      return { object: { category, urgency, needs_mark_personally: true, reason: "fake" } as never, tokens: 10 };
    },
    async text({ prompt }) {
      if (prompt.includes("Classification:")) return { text: "Fake summary: someone needs Mark.", tokens: 5 };
      return { text: "Thanks, I will come back to you tomorrow.", tokens: 5 };
    },
    ...overrides,
  };
}

class FakeMessenger implements MarkMessenger {
  sent: Array<{ blocks: unknown[]; text: string }> = [];
  reset() {
    this.sent = [];
  }
  async dm(blocks: unknown[], text: string) {
    this.sent.push({ blocks, text });
    return { channel: "DMARK", ts: `${this.sent.length}.000` };
  }
  async update() {}
}
export const fakeMessenger = new FakeMessenger();

class FakeExecutors implements Executors {
  slack: Array<{ channel: string; text: string; threadTs?: string }> = [];
  gmailSent: string[] = [];
  calendar: Array<{ eventId: string; response: string }> = [];
  notes: string[] = [];
  reset() {
    this.slack = [];
    this.gmailSent = [];
    this.calendar = [];
    this.notes = [];
  }
  async slackPost(channel: string, text: string, threadTs?: string) {
    this.slack.push({ channel, text, threadTs });
  }
  async gmailSendDraft(draftId: string) {
    this.gmailSent.push(draftId);
  }
  async calendarRespond(eventId: string, response: "accepted" | "declined" | "tentative") {
    this.calendar.push({ eventId, response });
  }
  async notifyMark(text: string) {
    this.notes.push(text);
  }
}
export const fakeExecutors = new FakeExecutors();

export function gmailMessage(partial: Partial<GmailMessage> & { from: string; subject: string; snippet?: string; extraHeaders?: Record<string, string> }): GmailMessage {
  const headers = [
    { name: "From", value: partial.from },
    { name: "Subject", value: partial.subject },
    { name: "To", value: "mark@example.com" },
    { name: "Message-ID", value: `<${partial.id ?? "m1"}@example.com>` },
    ...Object.entries(partial.extraHeaders ?? {}).map(([name, value]) => ({ name, value })),
  ];
  return { id: partial.id ?? "m1", threadId: partial.threadId ?? "t1", labelIds: partial.labelIds ?? ["INBOX", "UNREAD"], snippet: partial.snippet ?? "", internalDate: partial.internalDate ?? String(Date.now()), headers };
}

export function fakeGmail(messages: GmailMessage[]): GmailApi & { drafts: unknown[] } {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const api = {
    drafts: [] as unknown[],
    async watch() {
      return { historyId: "1" };
    },
    async listHistory() {
      return { messageIds: [...byId.keys()], latestHistoryId: "2" };
    },
    async listMessages() {
      return [...byId.keys()];
    },
    async getMessage(id: string) {
      return byId.get(id);
    },
    async getThreadMessages(threadId: string) {
      return messages.filter((m) => m.threadId === threadId);
    },
    async createDraft(args: unknown) {
      api.drafts.push(args);
      return { draftId: `draft_${api.drafts.length}` };
    },
    async sendDraft() {},
  };
  return api;
}

export function fakeCalendar(events: CalendarEvent[]): CalendarApi {
  return {
    async listChanged() {
      return { events, nextSyncToken: "tok" };
    },
    async listUpcoming() {
      return events;
    },
    async watch() {
      return { resourceId: "r1" };
    },
    async stopChannel() {},
    async respond() {},
  };
}

export const NY = (iso: string) => new Date(iso); // helper for readability: pass full ISO with offset
