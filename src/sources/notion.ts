import { env } from "@/src/config/env";
import { hmacSha256Hex, safeEqual } from "@/src/lib/hash";
import { log } from "@/src/lib/logger";
import { truncate } from "@/src/lib/time";
import { getNotion, plainText } from "@/src/notion/client";
import type { RawEvent, SourceAdapter } from "./types";

/**
 * Notion webhook payload (subset). See https://developers.notion.com/reference/webhooks-events-delivery
 */
interface NotionWebhookEvent {
  id: string;
  timestamp: string;
  type: string; // comment.created | page.properties_updated | page.created | ...
  entity: { id: string; type: "page" | "comment" | "database" | "block" | "data_source" };
  data?: { page_id?: string; parent?: { id: string; type: string }; updated_properties?: string[] };
  authors?: Array<{ id: string; type: string }>;
}

/** `X-Notion-Signature: sha256=<hmac>` over the raw body with the verification token. */
export function verifyNotionSignature(secret: string, rawBody: string, signatureHeader: string | null): boolean {
  if (!signatureHeader) return false;
  const expected = `sha256=${hmacSha256Hex(secret, rawBody)}`;
  return safeEqual(expected, signatureHeader);
}

function markNotionId(): string | undefined {
  return process.env.MARK_NOTION_USER_ID || undefined;
}

type RichText = Array<{ type: string; plain_text: string; mention?: { type: string; user?: { id: string } } }>;

function mentionsUser(rt: RichText | undefined, userId: string | undefined): boolean {
  if (!rt || !userId) return false;
  return rt.some((t) => t.type === "mention" && t.mention?.type === "user" && t.mention.user?.id === userId);
}

async function pageTitle(pageId: string): Promise<{ title: string; url?: string }> {
  try {
    const page = await getNotion().pages.retrieve({ page_id: pageId });
    if (!("properties" in page)) return { title: "Notion page" };
    const titleProp = Object.values(page.properties).find((p) => (p as { type: string }).type === "title");
    return { title: plainText(titleProp) || "Untitled", url: (page as { url?: string }).url };
  } catch {
    return { title: "Notion page" };
  }
}

export const notionAdapter: SourceAdapter = {
  name: "Notion",
  enabled: () => !!env().NOTION_TOKEN,

  async normalise(raw) {
    const ev = raw as NotionWebhookEvent;
    if (!ev?.type) return [];
    const me = markNotionId();
    const authoredByMe = !!me && (ev.authors ?? []).some((a) => a.id === me);
    if (authoredByMe) return [];

    if (ev.type === "comment.created") {
      const pageId = ev.data?.page_id ?? ev.data?.parent?.id;
      if (!pageId) return [];
      const comments = await getNotion().comments.list({ block_id: pageId, page_size: 50 }).catch(() => undefined);
      const c = comments?.results.find((x) => x.id === ev.entity.id) as { rich_text?: RichText; created_by?: { id: string }; discussion_id?: string } | undefined;
      const text = (c?.rich_text ?? []).map((t) => t.plain_text).join("");
      const mentioned = mentionsUser(c?.rich_text, me);
      const { title, url } = await pageTitle(pageId);
      return [{
        source: "Notion",
        kind: mentioned ? "notion_mention" : "notion_comment",
        externalId: `comment:${ev.entity.id}`,
        title: `${mentioned ? "Mentioned" : "Comment"} on "${truncate(title, 60)}": ${truncate(text, 60)}`,
        link: url,
        context: { fromId: c?.created_by?.id, threadKey: `notion:${pageId}:${c?.discussion_id ?? ev.entity.id}`, body: text.slice(0, 4000), meta: { pageId, commentId: ev.entity.id, discussionId: c?.discussion_id ?? null } },
        occurredAt: ev.timestamp,
        preset: mentioned ? { category: "reply_needed", urgency: 3 } : { category: "fyi", urgency: 2 },
      }];
    }

    if (ev.type === "page.properties_updated" && me) {
      const pageId = ev.entity.id;
      const page = await getNotion().pages.retrieve({ page_id: pageId }).catch(() => undefined);
      if (!page || !("properties" in page)) return [];
      const assigned = Object.values(page.properties).some((p) => {
        const prop = p as { type: string; people?: Array<{ id: string }> };
        return prop.type === "people" && (prop.people ?? []).some((u) => u.id === me);
      });
      if (!assigned) return [];
      const { title, url } = await pageTitle(pageId);
      return [{
        source: "Notion",
        kind: "notion_assignment",
        externalId: `assigned:${pageId}`,
        title: `Assigned: ${truncate(title, 80)}`,
        link: url,
        context: { threadKey: `notion:${pageId}`, meta: { pageId } },
        occurredAt: ev.timestamp,
        preset: { category: "decision", urgency: 3, ownerAgent: "tasker" },
      }];
    }
    return [];
  },

  /** Fallback: recently edited pages where a people property includes Mark. Needs MARK_NOTION_USER_ID. */
  async poll(now) {
    const me = markNotionId();
    if (!me) return [];
    try {
      const res = await getNotion().search({ filter: { property: "object", value: "page" }, sort: { direction: "descending", timestamp: "last_edited_time" }, page_size: 50 });
      const out: RawEvent[] = [];
      for (const p of res.results) {
        if (!("properties" in p)) continue;
        const edited = Date.parse((p as { last_edited_time: string }).last_edited_time);
        if (now.getTime() - edited > 30 * 60_000) continue;
        const assigned = Object.values(p.properties).some((prop) => {
          const x = prop as { type: string; people?: Array<{ id: string }> };
          return x.type === "people" && (x.people ?? []).some((u) => u.id === me);
        });
        if (!assigned) continue;
        const titleProp = Object.values(p.properties).find((x) => (x as { type: string }).type === "title");
        out.push({
          source: "Notion",
          kind: "notion_assignment",
          externalId: `assigned:${p.id}`,
          title: `Assigned: ${truncate(plainText(titleProp) || "Untitled", 80)}`,
          link: (p as { url?: string }).url,
          context: { threadKey: `notion:${p.id}`, meta: { pageId: p.id } },
          occurredAt: new Date(edited).toISOString(),
          preset: { category: "decision", urgency: 3, ownerAgent: "tasker" },
        });
      }
      return out;
    } catch (e) {
      log.warn("notion poll failed", { error: String(e) });
      return [];
    }
  },
};
