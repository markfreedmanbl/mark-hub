import type { Worker } from "./types";

/**
 * Scheduler (Phase 4): proposes calendar responses and slots. Every action
 * requires approval (calendar_respond / calendar_propose are external).
 *
 * TODO(phase 4):
 *  - look at free/busy around the invite and recommend accept / decline / tentative
 *  - for conflicts, propose which one to move and 2–3 alternative slots
 *  - for "find a slot with X" requests from the command parser, call CalendarApi.listUpcoming
 */
export const schedulerWorker: Worker = {
  name: "scheduler",
  allowedActions: ["calendar_respond", "calendar_propose", "none"],
  handles: (item) => item.kind.startsWith("calendar_") && item.kind !== "calendar_prep",
  async run(item) {
    const eventId = String(item.context?.meta?.eventId ?? "");
    if (item.kind === "calendar_invite" && eventId) {
      // Minimal proposal so Mark can act from the digest today; the smarter logic is the Phase 4 TODO.
      return {
        patch: { status: "awaiting_mark", autonomy: "L1", proposedAction: { kind: "calendar_respond", eventId, response: "accepted" }, draft: "Accept (default proposal; Scheduler heuristics pending)" },
        outcome: "proposed:accept",
      };
    }
    return { patch: { status: "awaiting_mark", autonomy: "L0", proposedAction: { kind: "none" } }, outcome: "parked:awaiting_mark" };
  },
};
