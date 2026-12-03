#!/usr/bin/env node
/**
 * Mark Hub hook for Claude Code. Installed by `pnpm install:claude-hooks`.
 * Reads the hook payload from stdin, POSTs a small summary to the hub, and
 * ALWAYS exits 0 within ~3 s so a hub outage never blocks a session.
 *
 * Config: ~/.claude/mark-hub.env with MARK_HUB_URL and CLAUDE_HOOK_SECRET
 * (or the same variables in the environment).
 */
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename } from "node:path";

function loadEnv() {
  const file = join(homedir(), ".claude", "mark-hub.env");
  const out = { ...process.env };
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
      if (m && !out[m[1]]) out[m[1]] = m[2];
    }
  }
  return out;
}

function lastAssistantPreview(transcriptPath) {
  try {
    if (!transcriptPath || !existsSync(transcriptPath)) return "";
    const lines = readFileSync(transcriptPath, "utf8").trim().split("\n").slice(-60).reverse();
    for (const line of lines) {
      try {
        const rec = JSON.parse(line);
        const msg = rec.message ?? rec;
        if ((rec.type === "assistant" || msg.role === "assistant") && Array.isArray(msg.content)) {
          const text = msg.content.filter((c) => c.type === "text").map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();
          if (text) return text.slice(0, 400);
        }
      } catch {}
    }
  } catch {}
  return "";
}

async function main() {
  const env = loadEnv();
  const url = env.MARK_HUB_URL;
  const secret = env.CLAUDE_HOOK_SECRET;
  if (!url || !secret) return;
  let input = "";
  try {
    input = readFileSync(0, "utf8");
  } catch {}
  let hook = {};
  try {
    hook = JSON.parse(input || "{}");
  } catch {}
  const event = hook.hook_event_name || process.argv[2] || "Stop";
  const cwd = hook.cwd || process.cwd();
  const payload = {
    event,
    session_id: hook.session_id || "unknown",
    cwd,
    project: basename(cwd),
    last_assistant_message_preview: event === "UserPromptSubmit" ? "" : lastAssistantPreview(hook.transcript_path),
    notification_type: hook.notification_type,
    message: hook.message,
    timestamp: new Date().toISOString(),
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    await fetch(`${url.replace(/\/$/, "")}/api/ingest/claude-code`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hook-secret": secret },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
  } catch {}
  clearTimeout(timer);
}

main().finally(() => process.exit(0));
