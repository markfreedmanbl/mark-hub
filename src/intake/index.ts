import { log } from "@/src/lib/logger";
import { getStore } from "@/src/notion";
import { externalKey, type RawEvent } from "@/src/sources/types";
import type { Item, NewItem } from "@/src/types/item";

export interface IngestResult {
  created: Item[];
  updated: Item[];
  resolved: Item[];
  skipped: number;
}

const OPEN = new Set(["new", "routed", "drafted", "awaiting_mark", "approved", "snoozed"]);

/**
 * Intake: normalise events into Items.
 *  - dedupe by Source + External ID (update in place, never duplicate)
 *  - `resolve` events close open items in the same thread
 *  - link related items (same thread key or same person)
 * Returns the items so the caller can start pipeline runs for `created`.
 */
export async function ingest(events: RawEvent[], now: Date = new Date()): Promise<IngestResult> {
  const store = getStore();
  const result: IngestResult = { created: [], updated: [], resolved: [], skipped: 0 };

  for (const ev of events) {
    const externalId = externalKey(ev.source, ev.externalId);

    if (ev.resolve) {
      const candidates = new Map<string, Item>();
      const byId = await store.items.findByExternalId(externalId);
      if (byId) candidates.set(byId.id, byId);
      if (ev.context.threadKey) for (const it of await store.items.findRelated({ threadKey: ev.context.threadKey })) candidates.set(it.id, it);
      for (const it of candidates.values()) {
        if (!OPEN.has(it.status)) continue;
        if (it.source !== ev.source) continue;
        const done = await store.items.update(it.id, { status: "done", decision: "auto_resolved", decisionNote: `Resolved at source: ${ev.title}` });
        result.resolved.push(done);
        log.info("intake resolved", { itemId: it.id, externalId });
      }
      continue;
    }

    const existing = await store.items.findByExternalId(externalId);
    if (existing) {
      if (OPEN.has(existing.status)) {
        const updated = await store.items.update(existing.id, {
          title: ev.title,
          link: ev.link ?? existing.link,
          context: { ...existing.context, ...ev.context, meta: { ...existing.context?.meta, ...ev.context.meta } },
        });
        result.updated.push(updated);
      } else {
        result.skipped++;
      }
      continue;
    }

    const newItem: NewItem = {
      title: ev.title,
      source: ev.source,
      kind: ev.kind,
      externalId,
      link: ev.link,
      context: ev.context,
      status: ev.preset?.status ?? "new",
      ownerAgent: ev.preset?.ownerAgent ?? "router",
      autonomy: ev.preset?.autonomy ?? "L1",
      category: ev.preset?.category,
      urgency: ev.preset?.urgency,
      summary: ev.preset?.summary,
      due: ev.preset?.due,
      created: now.toISOString(),
    };
    const created = await store.items.create(newItem);
    result.created.push(created);

    // Link related: same thread first, then same person (open items only).
    try {
      const related = await store.items.findRelated({ threadKey: ev.context.threadKey, fromId: ev.context.fromId });
      for (const r of related) {
        if (r.id === created.id) continue;
        await store.items.addRelated(created.id, r.id);
        await store.items.addRelated(r.id, created.id);
      }
    } catch (e) {
      log.warn("intake linking failed", { itemId: created.id, error: String(e) });
    }
    log.info("intake created", { itemId: created.id, externalId, kind: ev.kind, now: now.toISOString() });
  }
  return result;
}
