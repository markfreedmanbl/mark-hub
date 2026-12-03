import { z } from "zod";

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, "expected HH:MM");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  AI_GATEWAY_API_KEY: z.string().optional(),
  MODEL_ROUTER: z.string().default("anthropic/claude-sonnet-5-5"),
  MODEL_DRAFT: z.string().default("anthropic/claude-sonnet-5-5"),
  MODEL_CLASSIFY: z.string().default("anthropic/claude-haiku-5-5"),

  NOTION_TOKEN: z.string().optional(),
  NOTION_PARENT_PAGE_ID: z.string().optional(),
  NOTION_ITEMS_DS_ID: z.string().optional(),
  NOTION_RULES_DS_ID: z.string().optional(),
  NOTION_TASKS_DS_ID: z.string().optional(),
  NOTION_RUNLOG_DS_ID: z.string().optional(),
  NOTION_WEBHOOK_SECRET: z.string().optional(),

  SLACK_BOT_TOKEN: z.string().optional(),
  SLACK_USER_TOKEN: z.string().optional(),
  SLACK_SIGNING_SECRET: z.string().optional(),
  MARK_SLACK_USER_ID: z.string().optional(),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REFRESH_TOKEN: z.string().optional(),
  GMAIL_PUBSUB_TOPIC: z.string().optional(),
  GMAIL_PUBSUB_AUDIENCE: z.string().optional(),
  CALENDAR_CHANNEL_TOKEN: z.string().optional(),

  HUB_ALLOWED_EMAIL: z.string().optional(),
  AUTH_SECRET: z.string().optional(),
  APP_URL: z.string().default("http://localhost:3000"),

  CLAUDE_HOOK_SECRET: z.string().optional(),

  POPPER_BASE_URL: z.string().optional(),
  POPPER_API_KEY: z.string().optional(),
  POPPER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),

  CRON_SECRET: z.string().optional(),

  TIMEZONE: z.string().default("America/New_York"),
  WINDOW_START: hhmm.default("06:00"),
  WINDOW_END: hhmm.default("18:00"),
  DIGEST_TIMES: z
    .string()
    .default("06:00,12:00,17:30")
    .transform((s) => s.split(",").map((t) => t.trim()).filter(Boolean)),

  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Parsed, validated environment. Lazy so tests can set process.env first. */
export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${parsed.error.message}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Test helper: forget the cached env. */
export function resetEnvCache(): void {
  cached = undefined;
}

/** Throws a clear error when a required secret is missing for a code path. */
export function requireEnv<K extends keyof Env>(key: K): NonNullable<Env[K]> {
  const v = env()[key];
  if (v === undefined || v === null || v === "") {
    throw new Error(`Missing required env var ${String(key)}. See docs/SETUP.md.`);
  }
  return v as NonNullable<Env[K]>;
}
