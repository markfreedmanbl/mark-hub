/**
 * Installs the Mark Hub hooks into ~/.claude/settings.json (merging with what
 * is there) and copies the hook script to ~/.claude/hooks/.
 *
 *   MARK_HUB_URL=https://your-app.vercel.app CLAUDE_HOOK_SECRET=... pnpm install:claude-hooks
 *
 * Hooks installed: Stop, Notification (→ item awaiting Mark) and UserPromptSubmit (→ resolve).
 * Re-running is idempotent.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const url = process.env.MARK_HUB_URL;
const secret = process.env.CLAUDE_HOOK_SECRET;
if (!url || !secret) {
  console.error("Set MARK_HUB_URL and CLAUDE_HOOK_SECRET");
  process.exit(1);
}

const claudeDir = join(homedir(), ".claude");
const hooksDir = join(claudeDir, "hooks");
mkdirSync(hooksDir, { recursive: true });
const script = join(hooksDir, "mark-hub-hook.mjs");
copyFileSync(join(__dirname, "claude-hooks", "mark-hub-hook.mjs"), script);
writeFileSync(join(claudeDir, "mark-hub.env"), `MARK_HUB_URL=${url}\nCLAUDE_HOOK_SECRET=${secret}\n`, { mode: 0o600 });

const settingsPath = join(claudeDir, "settings.json");
type HookEntry = { matcher?: string; hooks: Array<{ type: "command"; command: string; timeout?: number }> };
type Settings = { hooks?: Record<string, HookEntry[]> } & Record<string, unknown>;
const settings: Settings = existsSync(settingsPath) ? (JSON.parse(readFileSync(settingsPath, "utf8")) as Settings) : {};
settings.hooks ??= {};

const command = `node "${script}"`;
for (const event of ["Stop", "Notification", "UserPromptSubmit"]) {
  const list = (settings.hooks[event] ??= []);
  const already = list.some((e) => e.hooks.some((h) => h.command.includes("mark-hub-hook")));
  if (!already) list.push({ matcher: "", hooks: [{ type: "command", command, timeout: 5 }] });
}
writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
console.log(`Installed hooks → ${settingsPath}`);
console.log(`Hook script     → ${script}`);
console.log(`Config          → ${join(claudeDir, "mark-hub.env")}`);
console.log("\nTest: echo '{\"session_id\":\"test\",\"cwd\":\"/tmp/demo\",\"hook_event_name\":\"Stop\"}' | node " + script);
