import { newId } from "@/src/lib/hash";
import { errorMessage, log } from "@/src/lib/logger";
import { getStore } from "./index";

/**
 * Wrap an agent run with structured logging to the Run Log DB.
 * Never throws because of logging itself; the wrapped error is rethrown.
 */
export async function withRunLog<T>(
  agent: string,
  itemId: string | undefined,
  fn: () => Promise<{ result: T; outcome: string; tokens?: number }>,
): Promise<T> {
  const store = getStore();
  const runId = newId(agent);
  const started = new Date().toISOString();
  let entryId: string | undefined;
  try {
    const e = await store.runLog.start({ runId, agent, itemId, started, outcome: "running" });
    entryId = e.id;
  } catch (e) {
    log.warn("run log start failed", { agent, error: errorMessage(e) });
  }
  try {
    const { result, outcome, tokens } = await fn();
    if (entryId) await store.runLog.finish(entryId, { finished: new Date().toISOString(), outcome, tokens }).catch(() => undefined);
    log.info("run finished", { agent, runId, itemId, outcome });
    return result;
  } catch (err) {
    const msg = errorMessage(err);
    if (entryId) await store.runLog.finish(entryId, { finished: new Date().toISOString(), outcome: "error", error: msg }).catch(() => undefined);
    log.error("run failed", { agent, runId, itemId, error: msg });
    throw err;
  }
}

/** Record a one-shot system marker (digest sent, ping sent, error DM sent, watch renewed...). */
export async function recordMarker(agent: string, outcome: string, extra?: { itemId?: string; error?: string; at?: Date }): Promise<void> {
  const now = (extra?.at ?? new Date()).toISOString();
  const { at: _at, ...rest } = extra ?? {};
  try {
    await getStore().runLog.record({ runId: newId(agent), agent, started: now, finished: now, outcome, ...rest });
  } catch (e) {
    log.warn("marker write failed", { agent, outcome, error: errorMessage(e) });
  }
}

/** Count markers with the outcome prefix since `since`. */
export async function countMarkers(agent: string, outcomePrefix: string, since: Date): Promise<number> {
  try {
    const rows = await getStore().runLog.query({ agent, outcomePrefix, since: since.toISOString(), limit: 100 });
    return rows.length;
  } catch (e) {
    log.warn("marker query failed", { agent, error: errorMessage(e) });
    return 0;
  }
}

const SYSTEM_AGENT = "system";

/** Tiny key/value store on top of Run Log markers (gmail historyId, calendar sync token...). */
export async function setSystemValue(key: string, value: string): Promise<void> {
  await recordMarker(SYSTEM_AGENT, `kv:${key}=${value}`);
}

export async function getSystemValue(key: string): Promise<string | undefined> {
  try {
    const rows = await getStore().runLog.query({ agent: SYSTEM_AGENT, outcomePrefix: `kv:${key}=`, limit: 1 });
    const row = rows[0];
    return row ? row.outcome.slice(`kv:${key}=`.length) : undefined;
  } catch (e) {
    log.warn("system value read failed", { key, error: errorMessage(e) });
    return undefined;
  }
}
