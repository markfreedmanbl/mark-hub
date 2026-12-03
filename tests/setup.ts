import { beforeEach } from "vitest";
import { resetEnvCache } from "@/src/config/env";
import { setLlm } from "@/src/lib/llm";
import { createMemoryStore } from "@/src/notion/memory-store";
import { setStore } from "@/src/notion/store";
import { setExecutors } from "@/src/actions/execute";
import { setMarkMessenger } from "@/src/slack/client";
import { setGmailApi } from "@/src/google/gmail";
import { setCalendarApi } from "@/src/google/calendar";
import { setPopperClient } from "@/src/sources/popper";
import { fakeLlm, fakeMessenger, fakeExecutors } from "./fakes";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.TIMEZONE = "America/New_York";
process.env.WINDOW_START = "06:00";
process.env.WINDOW_END = "18:00";
process.env.DIGEST_TIMES = "06:00,12:00,17:30";
process.env.WORKFLOW_DISABLED = "1";
process.env.MARK_SLACK_USER_ID = "UMARK";
process.env.SLACK_BOT_TOKEN = "xoxb-test";
process.env.SLACK_SIGNING_SECRET = "test-signing-secret";
process.env.HUB_ALLOWED_EMAIL = "mark@example.com";
process.env.CLAUDE_HOOK_SECRET = "hook-secret";
process.env.APP_URL = "https://hub.test";
process.env.LOG_LEVEL = "error";

beforeEach(() => {
  resetEnvCache();
  setStore(createMemoryStore());
  setLlm(fakeLlm());
  fakeMessenger.reset();
  setMarkMessenger(fakeMessenger);
  fakeExecutors.reset();
  setExecutors(fakeExecutors);
  setGmailApi(undefined);
  setCalendarApi(undefined);
  setPopperClient(undefined);
});
