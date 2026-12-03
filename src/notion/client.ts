import { Client } from "@notionhq/client";
import { requireEnv } from "@/src/config/env";

let client: Client | undefined;

export function getNotion(): Client {
  if (!client) {
    client = new Client({ auth: requireEnv("NOTION_TOKEN"), notionVersion: "2025-09-03" });
  }
  return client;
}

/** Split a long string into Notion rich_text items (2000 chars each, max 100 items). */
export function richText(s: string | undefined | null): Array<{ type: "text"; text: { content: string } }> {
  if (!s) return [];
  const chunks: string[] = [];
  for (let i = 0; i < s.length && chunks.length < 100; i += 2000) chunks.push(s.slice(i, i + 2000));
  return chunks.map((content) => ({ type: "text" as const, text: { content } }));
}

export function plainText(prop: unknown): string {
  if (!prop || typeof prop !== "object") return "";
  const p = prop as { type?: string; rich_text?: Array<{ plain_text: string }>; title?: Array<{ plain_text: string }> };
  const arr = p.type === "title" ? p.title : p.rich_text;
  return (arr ?? []).map((t) => t.plain_text).join("");
}

export function selectName(prop: unknown): string | undefined {
  const p = prop as { select?: { name: string } | null } | undefined;
  return p?.select?.name ?? undefined;
}

export function numberValue(prop: unknown): number | undefined {
  const p = prop as { number?: number | null } | undefined;
  return p?.number ?? undefined;
}

export function dateStart(prop: unknown): string | undefined {
  const p = prop as { date?: { start: string } | null } | undefined;
  return p?.date?.start ?? undefined;
}

export function urlValue(prop: unknown): string | undefined {
  const p = prop as { url?: string | null } | undefined;
  return p?.url ?? undefined;
}

export function relationIds(prop: unknown): string[] {
  const p = prop as { relation?: Array<{ id: string }> } | undefined;
  return (p?.relation ?? []).map((r) => r.id);
}

export function dateProp(isoValue: string | undefined | null) {
  return { date: isoValue ? { start: isoValue } : null };
}
