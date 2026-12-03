import { env } from "@/src/config/env";
import { getStore } from "@/src/notion";
import { recordMarker } from "@/src/notion/runlog";
import { log } from "@/src/lib/logger";
import type { RawEvent, SourceAdapter } from "./types";

/** Status vocabulary of a Popper agent invocation as seen by the hub. */
export type PopperStatus = "queued" | "running" | "input_required" | "completed" | "failed" | "unknown";

export interface PopperInvocation {
  invocationId: string;
  status: PopperStatus;
  title?: string;
  link?: string;
  prompt?: string; // what the agent is asking when input_required
  updatedAt?: string;
}

/** Client interface. The real HTTP client (agent_get) is TODO until credentials exist. */
export interface PopperClient {
  getInvocation(invocationId: string): Promise<PopperInvocation>;
}

export class FakePopperClient implements PopperClient {
  readonly state = new Map<string, PopperInvocation>();
  async getInvocation(invocationId: string): Promise<PopperInvocation> {
    return this.state.get(invocationId) ?? { invocationId, status: "unknown" };
  }
}

/**
 * TODO(phase 4): real client. Expected shape:
 *   GET {POPPER_BASE_URL}/agent_get?invocationId=... with Authorization: Bearer POPPER_API_KEY
 * Map the response status into PopperStatus above.
 */
export class HttpPopperClient implements PopperClient {
  constructor(private readonly baseUrl: string, private readonly apiKey: string) {}
  async getInvocation(invocationId: string): Promise<PopperInvocation> {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/agent_get?invocationId=${encodeURIComponent(invocationId)}`, {
      headers: { authorization: `Bearer ${this.apiKey}`, accept: "application/json" },
    });
    if (!res.ok) throw new Error(`popper agent_get ${res.status}`);
    const body = (await res.json()) as Record<string, unknown>;
    const raw = String(body.status ?? "unknown").toLowerCase();
    const status: PopperStatus = raw.includes("input") ? "input_required" : raw.includes("complete") || raw === "done" ? "completed" : raw.includes("fail") || raw.includes("error") ? "failed" : raw.includes("run") ? "running" : raw.includes("queue") ? "queued" : "unknown";
    return { invocationId, status, title: body.title as string | undefined, link: body.url as string | undefined, prompt: body.prompt as string | undefined };
  }
}

let client: PopperClient | undefined;
export function setPopperClient(c: PopperClient | undefined): void {
  client = c;
}
export function getPopperClient(): PopperClient {
  if (client) return client;
  const e = env();
  client = e.POPPER_ENABLED && e.POPPER_BASE_URL && e.POPPER_API_KEY ? new HttpPopperClient(e.POPPER_BASE_URL, e.POPPER_API_KEY) : new FakePopperClient();
  return client;
}

const REG_AGENT = "popper";

/** Register an invocation to poll. Stored as a Run Log marker (no fifth DB). */
export async function registerPopperRun(invocationId: string, label?: string): Promise<void> {
  await recordMarker(REG_AGENT, `registered:${invocationId}:${label ?? ""}`);
}

export async function closePopperRun(invocationId: string): Promise<void> {
  await recordMarker(REG_AGENT, `closed:${invocationId}`);
}

/** Registered-but-not-closed invocation ids from the last 14 days. */
export async function listRegisteredPopperRuns(now: Date): Promise<Array<{ invocationId: string; label: string }>> {
  const since = new Date(now.getTime() - 14 * 24 * 3600_000).toISOString();
  const rows = await getStore().runLog.query({ agent: REG_AGENT, since, limit: 500 });
  const closed = new Set(rows.filter((r) => r.outcome.startsWith("closed:")).map((r) => r.outcome.slice("closed:".length)));
  const out = new Map<string, string>();
  for (const r of rows) {
    if (!r.outcome.startsWith("registered:")) continue;
    const [, id, ...rest] = r.outcome.split(":");
    if (id && !closed.has(id)) out.set(id, rest.join(":"));
  }
  return [...out.entries()].map(([invocationId, label]) => ({ invocationId, label }));
}

export function popperEventFor(inv: PopperInvocation, label: string, now: Date): RawEvent | undefined {
  const base = {
    source: "Popper" as const,
    kind: "popper_run" as const,
    link: inv.link,
    occurredAt: inv.updatedAt ?? now.toISOString(),
  };
  const name = inv.title || label || inv.invocationId;
  if (inv.status === "input_required") {
    return {
      ...base,
      externalId: `${inv.invocationId}:input`,
      title: `Popper needs input: ${name}`,
      context: { threadKey: `popper:${inv.invocationId}`, body: inv.prompt, meta: { invocationId: inv.invocationId, popperStatus: inv.status } },
      preset: { category: "agent_waiting", urgency: 4, ownerAgent: "reminder", autonomy: "L0", status: "awaiting_mark", summary: `Popper run "${name}" is waiting for your input.` },
    };
  }
  if (inv.status === "completed" || inv.status === "failed") {
    return {
      ...base,
      externalId: `${inv.invocationId}:${inv.status}`,
      title: `Popper ${inv.status}: ${name}`,
      context: { threadKey: `popper:${inv.invocationId}`, meta: { invocationId: inv.invocationId, popperStatus: inv.status } },
      preset: { category: "agent_waiting", urgency: inv.status === "failed" ? 3 : 2, ownerAgent: "reminder", autonomy: "L0", status: "awaiting_mark", summary: `Popper run "${name}" ${inv.status}; acknowledge to close it.` },
    };
  }
  return undefined;
}

export const popperAdapter: SourceAdapter = {
  name: "Popper",
  enabled: () => true, // registration works now; the real client is gated by POPPER_ENABLED
  async normalise() {
    return [];
  },
  async poll(now) {
    const runs = await listRegisteredPopperRuns(now);
    const events: RawEvent[] = [];
    for (const r of runs) {
      try {
        const inv = await getPopperClient().getInvocation(r.invocationId);
        const ev = popperEventFor(inv, r.label, now);
        if (ev) events.push(ev);
      } catch (e) {
        log.warn("popper poll failed", { invocationId: r.invocationId, error: String(e) });
      }
    }
    return events;
  },
  /** input_required items resolve themselves when the run moves on. */
  async isResolved(item) {
    const id = item.context?.meta?.invocationId as string | undefined;
    if (!id || item.context?.meta?.popperStatus !== "input_required") return false;
    const inv = await getPopperClient().getInvocation(id);
    return inv.status !== "input_required" && inv.status !== "unknown";
  },
};
