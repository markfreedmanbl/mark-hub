import { z } from "zod";
import { truncate } from "@/src/lib/time";
import type { RawEvent, SourceAdapter } from "./types";

/** Payload posted by the hook script (scripts/claude-hooks/mark-hub-hook.sh). */
export const claudeHookPayload = z.object({
  event: z.enum(["Stop", "Notification", "UserPromptSubmit", "SessionEnd"]),
  session_id: z.string().min(1),
  cwd: z.string().optional().default(""),
  project: z.string().optional().default(""),
  last_assistant_message_preview: z.string().optional().default(""),
  notification_type: z.string().optional(),
  message: z.string().optional(),
  timestamp: z.string().optional(),
});
export type ClaudeHookPayload = z.infer<typeof claudeHookPayload>;

export function normaliseClaudeHook(p: ClaudeHookPayload, now = new Date()): RawEvent[] {
  const occurredAt = p.timestamp && !Number.isNaN(Date.parse(p.timestamp)) ? new Date(p.timestamp).toISOString() : now.toISOString();
  const project = p.project || p.cwd.split("/").filter(Boolean).pop() || "unknown project";
  const threadKey = `claude:${p.session_id}`;

  if (p.event === "UserPromptSubmit" || p.event === "SessionEnd") {
    return [{
      source: "ClaudeCode",
      kind: "claude_session",
      externalId: p.session_id,
      title: `Claude session continued (${project})`,
      context: { threadKey, meta: { sessionId: p.session_id, cwd: p.cwd, project } },
      occurredAt,
      resolve: true,
    }];
  }

  const preview = (p.last_assistant_message_preview || p.message || "").replace(/\s+/g, " ").trim();
  const waitingFor = p.event === "Notification" ? (p.notification_type ?? "input") : "your reply";
  return [{
    source: "ClaudeCode",
    kind: "claude_session",
    // One item per waiting episode: a later Stop after Mark prompted again gets a new id.
    externalId: `${p.session_id}:${Date.parse(occurredAt)}`,
    title: `Claude Code waiting (${project}): ${truncate(preview, 70) || waitingFor}`,
    context: {
      threadKey,
      body: preview.slice(0, 2000),
      meta: { sessionId: p.session_id, cwd: p.cwd, project, hookEvent: p.event, notificationType: p.notification_type ?? null },
    },
    occurredAt,
    preset: { category: "agent_waiting", urgency: 3, ownerAgent: "reminder", autonomy: "L0", status: "awaiting_mark", summary: `Claude Code in ${project} is waiting for ${waitingFor}.` },
  }];
}

export const claudeCodeAdapter: SourceAdapter = {
  name: "ClaudeCode",
  enabled: () => true,
  async normalise(raw) {
    const parsed = claudeHookPayload.safeParse(raw);
    if (!parsed.success) throw new Error(`bad hook payload: ${parsed.error.message}`);
    return normaliseClaudeHook(parsed.data);
  },
};
