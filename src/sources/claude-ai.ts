import type { SourceAdapter } from "./types";

/**
 * claude.ai chats: DISABLED STUB.
 *
 * There is no public API or webhook for claude.ai conversations, so the hub
 * cannot know when a chat is waiting on Mark. Keeping the adapter means the
 * Source enum, hub filters and docs already account for it. If an API or a
 * browser-extension bridge appears, implement `normalise` to accept
 * { conversationId, title, url, lastMessagePreview } and post to
 * /api/ingest/claude-ai (route not yet created on purpose).
 */
export const claudeAiAdapter: SourceAdapter = {
  name: "ClaudeAI",
  enabled: () => false,
  async normalise() {
    return [];
  },
};
