/**
 * Smart thresholds. Everything the Escalator and Reminder worker tune lives here.
 * Durations are minutes unless noted.
 */
export const thresholds = {
  /** Urgency 5 → real-time DM (inside the window). 3–4 → next digest. 1–2 / fyi → hub only. */
  realtimeMinUrgency: 5,
  digestMinUrgency: 3,

  /** Meeting starting within this many minutes that still needs a response is urgency 5. */
  meetingSoonMinutes: 60,

  /** Claude Code session waiting on Mark: remind after 30 min idle, again at 2 h, then digest only. */
  claudeReminderMinutes: [30, 120] as readonly number[],

  /** Popper: input_required after 15 min; completed-unacknowledged after 60 min; then digest only. */
  popperInputRequiredMinutes: [15] as readonly number[],
  popperCompletedMinutes: [60] as readonly number[],

  /** Unanswered Slack DM or mention to Mark becomes "waiting on Mark" after 2 h. */
  slackUnansweredMinutes: 120,

  /** Email needing a reply: same day. Expressed as a due time of WINDOW_END on the day received. */
  emailReplySameDay: true,

  /** Max real-time pings per rolling hour; overflow rolls into the next digest. */
  maxRealtimePingsPerHour: 3,

  /** Error DMs to Mark at most once per this many minutes. */
  errorDmCooldownMinutes: 60,

  /** Approvals expire after this many hours; the guard refuses older ones. */
  approvalTtlHours: 24,

  /**
   * People whose messages are urgency 5 by default (exec / client escalation).
   * Emails or Slack user ids. Empty until Mark fills it in (DECISIONS.md, question A).
   */
  execSenders: [] as readonly string[],

  /** Email senders / Slack users that are never routed (hard ignore). */
  ignoredSenders: [] as readonly string[],
} as const;

export type Thresholds = typeof thresholds;
