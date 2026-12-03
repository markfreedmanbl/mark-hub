export type Command =
  | { verb: "approve"; ref: Ref }
  | { verb: "reject"; ref: Ref; note?: string }
  | { verb: "snooze"; ref: Ref; until: string }
  | { verb: "done"; ref: Ref }
  | { verb: "draft"; ref: Ref; instruction: string }
  | { verb: "open"; ref: Ref }
  | { verb: "list"; view?: string }
  | { verb: "help" };

/** A reference to an item: digest number or Notion id. */
export type Ref = { kind: "number"; n: number } | { kind: "id"; id: string };

export interface ParsedCommands {
  commands: Command[];
  /** Parser used: deterministic grammar or LLM fallback. */
  via: "grammar" | "llm";
  unparsed?: string;
}
