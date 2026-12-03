import { google } from "googleapis";
import { googleAuth } from "./auth";

export interface GmailHeader {
  name: string;
  value: string;
}
export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  internalDate: string; // ms epoch as string
  headers: GmailHeader[];
}

/** Narrow Gmail surface used by the adapter and workers. Faked in tests. */
export interface GmailApi {
  watch(topicName: string): Promise<{ historyId: string; expiration?: string }>;
  listHistory(startHistoryId: string): Promise<{ messageIds: string[]; latestHistoryId?: string }>;
  listMessages(query: string, max: number): Promise<string[]>;
  getMessage(id: string): Promise<GmailMessage | undefined>;
  getThreadMessages(threadId: string): Promise<GmailMessage[]>;
  /** Internal action: allowed without approval. */
  createDraft(args: { threadId?: string; to: string; subject: string; body: string; inReplyTo?: string; references?: string }): Promise<{ draftId: string }>;
  /** EXTERNAL. Only src/actions/execute.ts may call this, after the guard. */
  sendDraft(draftId: string): Promise<void>;
}

const HEADERS = ["From", "To", "Cc", "Subject", "Date", "List-Unsubscribe", "Precedence", "Auto-Submitted", "Message-ID", "References", "In-Reply-To", "Reply-To"];

function toMessage(m: { id?: string | null; threadId?: string | null; labelIds?: string[] | null; snippet?: string | null; internalDate?: string | null; payload?: { headers?: Array<{ name?: string | null; value?: string | null }> | null } | null }): GmailMessage {
  return {
    id: m.id ?? "",
    threadId: m.threadId ?? "",
    labelIds: m.labelIds ?? [],
    snippet: m.snippet ?? "",
    internalDate: m.internalDate ?? String(Date.now()),
    headers: (m.payload?.headers ?? []).map((h) => ({ name: h.name ?? "", value: h.value ?? "" })),
  };
}

function base64url(s: string): string {
  return Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function createRealGmailApi(): GmailApi {
  const gmail = google.gmail({ version: "v1", auth: googleAuth() });
  return {
    async watch(topicName) {
      const res = await gmail.users.watch({ userId: "me", requestBody: { topicName, labelIds: ["INBOX"], labelFilterBehavior: "INCLUDE" } });
      return { historyId: res.data.historyId ?? "", expiration: res.data.expiration ?? undefined };
    },
    async listHistory(startHistoryId) {
      const ids = new Set<string>();
      let pageToken: string | undefined;
      let latest: string | undefined;
      do {
        const res = await gmail.users.history.list({ userId: "me", startHistoryId, historyTypes: ["messageAdded"], labelId: "INBOX", pageToken, maxResults: 500 });
        for (const h of res.data.history ?? []) for (const a of h.messagesAdded ?? []) if (a.message?.id) ids.add(a.message.id);
        latest = res.data.historyId ?? latest;
        pageToken = res.data.nextPageToken ?? undefined;
      } while (pageToken);
      return { messageIds: [...ids], latestHistoryId: latest };
    },
    async listMessages(query, max) {
      const res = await gmail.users.messages.list({ userId: "me", q: query, maxResults: max });
      return (res.data.messages ?? []).map((m) => m.id ?? "").filter(Boolean);
    },
    async getMessage(id) {
      try {
        const res = await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: HEADERS });
        return toMessage(res.data);
      } catch {
        return undefined;
      }
    },
    async getThreadMessages(threadId) {
      const res = await gmail.users.threads.get({ userId: "me", id: threadId, format: "metadata", metadataHeaders: HEADERS });
      return (res.data.messages ?? []).map(toMessage);
    },
    async createDraft({ threadId, to, subject, body, inReplyTo, references }) {
      const lines = [`To: ${to}`, `Subject: ${subject}`, "Content-Type: text/plain; charset=utf-8", "MIME-Version: 1.0"];
      if (inReplyTo) lines.push(`In-Reply-To: ${inReplyTo}`);
      if (references) lines.push(`References: ${references}`);
      const raw = base64url(`${lines.join("\r\n")}\r\n\r\n${body}`);
      const res = await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw, threadId } } });
      return { draftId: res.data.id ?? "" };
    },
    async sendDraft(draftId) {
      await gmail.users.drafts.send({ userId: "me", requestBody: { id: draftId } });
    },
  };
}

let api: GmailApi | undefined;
export function setGmailApi(a: GmailApi | undefined): void {
  api = a;
}
export function getGmailApi(): GmailApi {
  if (!api) api = createRealGmailApi();
  return api;
}

export function header(m: GmailMessage, name: string): string | undefined {
  return m.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;
}

export function parseAddress(raw: string | undefined): { name?: string; email?: string } {
  if (!raw) return {};
  const m = raw.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1]?.trim() || undefined, email: m[2]?.trim().toLowerCase() };
  return { email: raw.trim().toLowerCase() };
}
