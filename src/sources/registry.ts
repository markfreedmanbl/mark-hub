import type { Source } from "@/src/types/item";
import { calendarAdapter } from "./calendar";
import { claudeAiAdapter } from "./claude-ai";
import { claudeCodeAdapter } from "./claude-code";
import { gmailAdapter } from "./gmail";
import { notionAdapter } from "./notion";
import { popperAdapter } from "./popper";
import { slackAdapter } from "./slack";
import type { SourceAdapter } from "./types";

export const adapters: SourceAdapter[] = [slackAdapter, gmailAdapter, notionAdapter, calendarAdapter, claudeCodeAdapter, popperAdapter, claudeAiAdapter];

export function adapterFor(source: Source): SourceAdapter | undefined {
  return adapters.find((a) => a.name === source);
}

export function enabledAdapters(): SourceAdapter[] {
  return adapters.filter((a) => a.enabled());
}
