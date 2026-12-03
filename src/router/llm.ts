import { z } from "zod";
import { models } from "@/src/config/models";
import { llm } from "@/src/lib/llm";
import { truncate } from "@/src/lib/time";
import { CATEGORIES, type Item } from "@/src/types/item";

export const classificationSchema = z.object({
  category: z.enum(CATEGORIES),
  urgency: z.number().int().min(1).max(5),
  needs_mark_personally: z.boolean().describe("True if only Mark can act (decision, personal relationship, approval)."),
  reason: z.string().max(200),
});
export type Classification = z.infer<typeof classificationSchema>;

const CLASSIFY_SYSTEM = `You triage inbound items for Mark Freedman, a busy senior leader at Brainlabs, a media agency.
Classify each item. Categories:
- reply_needed: someone is waiting for Mark to answer.
- decision: Mark must choose/approve something (invites, budgets, assignments).
- fyi: useful to know, no action.
- waiting_on_others: Mark asked someone for something and is waiting on them.
- agent_waiting: an automated agent/session is paused waiting on Mark.
- ignore: noise (newsletters, automated notifications, marketing, chatter not involving Mark).
Urgency 1-5: 5 = exec or client escalation, or a meeting in under an hour; 4 = today; 3 = this week; 2 = low; 1 = negligible.
Be conservative with 5: only exec/client escalation or something time-critical within the hour.`;

const SUMMARY_SYSTEM = `Write a one-line summary (max 140 characters) for Mark, in plain English, stating who wants what and by when. No preamble, no quotes, no emoji.`;

export function describeItem(item: Item): string {
  const c = item.context;
  return [
    `Source: ${item.source} (${item.kind})`,
    `Title: ${item.title}`,
    c?.from ? `From: ${c.from}` : undefined,
    c?.meta ? `Meta: ${JSON.stringify(c.meta)}` : undefined,
    c?.body ? `Body:\n${truncate(c.body, 3000)}` : undefined,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function classifyWithLlm(item: Item): Promise<{ result: Classification; tokens: number }> {
  const { object, tokens } = await llm().object({
    model: models.classify(),
    schema: classificationSchema,
    name: "classification",
    system: CLASSIFY_SYSTEM,
    prompt: describeItem(item),
  });
  return { result: object, tokens };
}

export async function summariseWithLlm(item: Item, classification: Classification): Promise<{ summary: string; tokens: number }> {
  const { text, tokens } = await llm().text({
    model: models.router(),
    system: SUMMARY_SYSTEM,
    prompt: `${describeItem(item)}\n\nClassification: ${classification.category}, urgency ${classification.urgency}. Reason: ${classification.reason}`,
  });
  return { summary: truncate(text.trim().split("\n")[0] ?? "", 180), tokens };
}
