import { z } from "zod";
import { models } from "@/src/config/models";
import { llm } from "@/src/lib/llm";
import type { Command, ParsedCommands, Ref } from "./types";

const numRef = (s: string): Ref => (/^\d+$/.test(s) ? { kind: "number", n: Number(s) } : { kind: "id", id: s });

/**
 * Deterministic grammar for the common shapes:
 *   approve 2 | approve 2 and 3 | reject 4 (too long) | snooze 5 till 3pm | snooze 1 tomorrow
 *   done 6 | draft reply to 1 saying no | open 2 | list drafts | help
 * Clauses are separated by commas, semicolons or " and ".
 */
export function parseGrammar(text: string): Command[] | undefined {
  const clauses = text
    .trim()
    .replace(/\s+/g, " ")
    .split(/\s*(?:,|;|\band then\b|\bthen\b)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);
  const out: Command[] = [];
  for (const clause of clauses) {
    const c = clause.toLowerCase().replace(/^(please|ok|okay|yes)\s+/, "");
    let m: RegExpMatchArray | null;
    if (c === "help" || c === "?") {
      out.push({ verb: "help" });
    } else if ((m = c.match(/^(?:list|show)(?:\s+(?:me\s+)?(.+))?$/))) {
      out.push({ verb: "list", view: m[1]?.trim() });
    } else if ((m = c.match(/^(approve|ok|send|yes|lgtm)\s+(.+)$/))) {
      for (const r of splitRefs(m[2]!)) out.push({ verb: "approve", ref: r });
    } else if ((m = c.match(/^(reject|no|decline|drop|dismiss)\s+([\w\- ]+?)(?:\s*\((.+)\)|\s+because\s+(.+))?$/))) {
      const note = m[3] ?? m[4];
      for (const r of splitRefs(m[2]!)) out.push({ verb: "reject", ref: r, note });
    } else if ((m = c.match(/^snooze\s+([\w\- ]+?)(?:\s+(?:till|until|to|for)\s+(.+)|\s+(tomorrow|tmrw))?$/))) {
      const until = (m[2] ?? m[3] ?? "1h").trim();
      for (const r of splitRefs(m[1]!)) out.push({ verb: "snooze", ref: r, until });
    } else if ((m = c.match(/^(?:done|mark done|ack|acknowledge|resolve|close)\s+(.+)$/))) {
      for (const r of splitRefs(m[1]!)) out.push({ verb: "done", ref: r });
    } else if ((m = c.match(/^(?:draft|redraft|rewrite)(?:\s+(?:a\s+)?reply)?\s+(?:to|for)\s+(\w+)\s+(?:saying|that|:)\s*(.+)$/))) {
      out.push({ verb: "draft", ref: numRef(m[1]!), instruction: m[2]!.trim() });
    } else if ((m = c.match(/^open\s+(\w+)$/))) {
      out.push({ verb: "open", ref: numRef(m[1]!) });
    } else {
      return undefined; // hand the whole text to the LLM
    }
  }
  return out.length ? out : undefined;
}

function splitRefs(s: string): Ref[] {
  return s
    .split(/\s*(?:and|&|\+|\s)\s*/i)
    .map((x) => x.trim())
    .filter((x) => x && x !== "and")
    .map(numRef);
}

const llmSchema = z.object({
  commands: z.array(
    z.object({
      verb: z.enum(["approve", "reject", "snooze", "done", "draft", "open", "list", "help"]),
      ref: z.string().optional().describe("Digest number or item id the command applies to"),
      until: z.string().optional().describe("For snooze: '1h', '3pm', 'tomorrow'"),
      note: z.string().optional(),
      instruction: z.string().optional().describe("For draft: what the reply should say"),
      view: z.string().optional(),
    }),
  ),
  unparsed: z.string().optional().describe("Any part of the text you could not map to a command"),
});

const SYSTEM = `You convert Mark's short instructions about numbered digest items into structured commands.
Verbs: approve (send the proposed action), reject, snooze (until a time), done (acknowledge, no action), draft (rewrite the reply with an instruction), open, list, help.
Never invent item numbers. If the text is conversational or unclear, return no commands and put the text in unparsed.`;

/** Grammar first (free, deterministic); LLM only for anything it cannot parse. */
export async function parseCommands(text: string): Promise<ParsedCommands> {
  const g = parseGrammar(text);
  if (g) return { commands: g, via: "grammar" };
  const { object } = await llm().object({ model: models.classify(), schema: llmSchema, name: "commands", system: SYSTEM, prompt: text });
  const commands: Command[] = [];
  for (const c of object.commands) {
    const ref = c.ref ? numRef(c.ref) : undefined;
    switch (c.verb) {
      case "approve":
      case "done":
      case "open":
        if (ref) commands.push({ verb: c.verb, ref });
        break;
      case "reject":
        if (ref) commands.push({ verb: "reject", ref, note: c.note });
        break;
      case "snooze":
        if (ref) commands.push({ verb: "snooze", ref, until: c.until ?? "1h" });
        break;
      case "draft":
        if (ref) commands.push({ verb: "draft", ref, instruction: c.instruction ?? "" });
        break;
      case "list":
        commands.push({ verb: "list", view: c.view });
        break;
      case "help":
        commands.push({ verb: "help" });
        break;
    }
  }
  return { commands, via: "llm", unparsed: object.unparsed };
}
