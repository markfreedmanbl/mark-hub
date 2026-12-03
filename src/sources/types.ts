import type { Item, ItemContext, ItemKind, Source } from "@/src/types/item";

/** A normalised source event. Intake turns these into Items. */
export interface RawEvent {
  source: Source;
  kind: ItemKind;
  /** Stable id within the source (intake prefixes it with the source name). */
  externalId: string;
  title: string;
  link?: string;
  context: ItemContext;
  occurredAt: string; // ISO
  /**
   * When true this event means "Mark has dealt with it": intake resolves open
   * items matching externalId / threadKey instead of creating anything.
   */
  resolve?: boolean;
  /** Adapter-level pre-classification (e.g. newsletter → ignore, meeting due). */
  preset?: Partial<Pick<Item, "category" | "urgency" | "ownerAgent" | "autonomy" | "status" | "due" | "summary">>;
}

export interface SourceAdapter {
  readonly name: Source;
  /** False when credentials are missing or the adapter is a stub. */
  enabled(): boolean;
  /** Turn a webhook/push/hook payload into events. */
  normalise(raw: unknown, meta?: Record<string, string>): Promise<RawEvent[]>;
  /** Pull-based fallback run by the cron tick. */
  poll?(now: Date): Promise<RawEvent[]>;
  /** Has Mark dealt with this item at the source (replied, responded, prompted)? */
  isResolved?(item: Item, now: Date): Promise<boolean>;
}

export function externalKey(source: Source, id: string): string {
  return `${source}:${id}`;
}
