import type { Worker } from "./types";

/**
 * Chaser (Phase 4): proposes nudges to people who owe Mark something.
 * Sending a nudge is external → always L1.
 *
 * TODO(phase 4):
 *  - detect "waiting_on_others" from Mark's own outbound asks (Slack threads he started, emails he sent with a question)
 *  - after N days without a reply draft a short nudge via the Drafter prompt
 */
export const chaserWorker: Worker = {
  name: "chaser",
  allowedActions: ["slack_nudge", "gmail_send_draft", "none"],
  handles: (item) => item.category === "waiting_on_others",
  async run() {
    return { patch: { status: "awaiting_mark", autonomy: "L1", proposedAction: { kind: "none" } }, outcome: "parked:awaiting_mark (chaser TODO)" };
  },
};
