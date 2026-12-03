import { models } from "@/src/config/models";
import { getGmailApi, header, parseAddress } from "@/src/google/gmail";
import { googleConfigured } from "@/src/google/auth";
import { llm } from "@/src/lib/llm";
import { describeItem } from "@/src/router/llm";
import type { Item, ProposedAction } from "@/src/types/item";
import type { Worker } from "./types";

const DRAFT_SYSTEM = `You draft replies on behalf of Mark Freedman (senior leader at Brainlabs, a media agency).
Voice: warm, direct, brief. British English. No em dashes. No sign-off flourishes. No emoji.
If the message asks for a decision Mark has not made, draft a holding reply that asks the one clarifying question that matters or says when he will come back to them.
Return only the reply text.`;

/**
 * Drafter: Slack and Gmail replies. Gmail → a real Gmail draft (internal
 * action, allowed). Slack → draft stored on the Item. Sending is a separate,
 * approved action executed through the guard.
 */
export const drafterWorker: Worker = {
  name: "drafter",
  allowedActions: ["slack_reply", "gmail_send_draft", "none"],
  handles: (item) => item.category === "reply_needed" && (item.source === "Slack" || item.source === "Gmail"),
  async run(item) {
    const { text, tokens } = await llm().text({
      model: models.draft(),
      system: DRAFT_SYSTEM,
      prompt: `${describeItem(item)}\n\nDraft Mark's reply${item.source === "Slack" ? " as a Slack message" : " as an email body"}.`,
    });
    const draft = text.trim();
    let proposedAction: ProposedAction;
    let outcome: string;

    if (item.source === "Gmail" && googleConfigured()) {
      const meta = item.context?.meta ?? {};
      const to = parseAddress(String(meta.replyTo ?? item.context?.from ?? "")).email ?? String(item.context?.fromId ?? "");
      const subject = String(meta.subject ?? "");
      const { draftId } = await getGmailApi().createDraft({
        threadId: String(meta.threadId ?? "") || undefined,
        to,
        subject: subject.toLowerCase().startsWith("re:") ? subject : `Re: ${subject}`,
        body: draft,
        inReplyTo: (meta.messageId as string | null) ?? undefined,
        references: [meta.references, meta.messageId].filter(Boolean).join(" ") || undefined,
      });
      proposedAction = { kind: "gmail_send_draft", draftId, threadId: String(meta.threadId ?? "") || undefined };
      outcome = `gmail-draft:${draftId}`;
    } else if (item.source === "Slack") {
      const meta = item.context?.meta ?? {};
      proposedAction = { kind: "slack_reply", channel: String(meta.channel ?? ""), threadTs: (meta.threadTs as string | null) ?? (meta.channelType === "im" ? undefined : String(meta.ts ?? "")), text: draft };
      outcome = "slack-draft";
    } else {
      proposedAction = { kind: "none" };
      outcome = "draft-only";
    }
    return { patch: { draft, proposedAction, status: "awaiting_mark", autonomy: "L1" }, outcome, tokens };
  },
};

export { header };
