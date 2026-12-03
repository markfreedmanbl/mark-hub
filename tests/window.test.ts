import { describe, expect, it } from "vitest";
import { dueDigestSlot, isInsideWindow, nextWindowOpen, parseSnoozeUntil, tomorrowWindowOpen, type WindowConfig } from "@/src/config/window";

const cfg: WindowConfig = { timezone: "America/New_York", start: "06:00", end: "18:00", digestTimes: ["06:00", "12:00", "17:30"] };

describe("operating window", () => {
  it("is inside between 06:00 and 18:00 New York (EST)", () => {
    expect(isInsideWindow("2026-12-03T11:00:00Z", cfg)).toBe(true); // 06:00 EST
    expect(isInsideWindow("2026-12-03T10:59:00Z", cfg)).toBe(false); // 05:59 EST
    expect(isInsideWindow("2026-12-03T22:59:00Z", cfg)).toBe(true); // 17:59 EST
    expect(isInsideWindow("2026-12-03T23:00:00Z", cfg)).toBe(false); // 18:00 EST
  });
  it("follows DST (EDT in July)", () => {
    expect(isInsideWindow("2026-07-01T10:00:00Z", cfg)).toBe(true); // 06:00 EDT
    expect(isInsideWindow("2026-07-01T09:59:00Z", cfg)).toBe(false);
  });
  it("respects a configurable end (19:00)", () => {
    expect(isInsideWindow("2026-12-03T23:30:00Z", { ...cfg, end: "19:00" })).toBe(true); // 18:30 EST
  });
  it("computes next window open across midnight", () => {
    const open = nextWindowOpen("2026-12-03T23:30:00Z", cfg); // 18:30 EST → tomorrow 06:00 EST
    expect(open.toISOString()).toBe("2026-12-04T11:00:00.000Z");
    expect(nextWindowOpen("2026-12-03T15:00:00Z", cfg).toISOString()).toBe("2026-12-03T15:00:00.000Z");
  });
  it("snooze tomorrow wakes at next day's window start", () => {
    expect(tomorrowWindowOpen("2026-12-03T15:00:00Z", cfg).toISOString()).toBe("2026-12-04T11:00:00.000Z");
  });
});

describe("digest slots", () => {
  it("is due at 06:00 and not before", () => {
    expect(dueDigestSlot("2026-12-03T10:58:00Z", new Set(), cfg)).toBeUndefined();
    expect(dueDigestSlot("2026-12-03T11:02:00Z", new Set(), cfg)).toBe("06:00");
  });
  it("sends each slot once and the latest due slot only", () => {
    expect(dueDigestSlot("2026-12-03T11:30:00Z", new Set(["06:00"]), cfg)).toBeUndefined();
    expect(dueDigestSlot("2026-12-03T17:05:00Z", new Set(["06:00"]), cfg)).toBe("12:00");
    expect(dueDigestSlot("2026-12-03T22:40:00Z", new Set(["06:00", "12:00"]), cfg)).toBe("17:30");
  });
  it("never fires outside the window", () => {
    expect(dueDigestSlot("2026-12-03T23:30:00Z", new Set(), { ...cfg, digestTimes: ["19:00"] })).toBeUndefined();
  });
});

describe("snooze phrases", () => {
  const now = new Date("2026-12-03T15:00:00Z"); // 10:00 EST
  it("parses relative and clock times", () => {
    expect(parseSnoozeUntil("1h", now, cfg)?.toISOString()).toBe("2026-12-03T16:00:00.000Z");
    expect(parseSnoozeUntil("3pm", now, cfg)?.toISOString()).toBe("2026-12-03T20:00:00.000Z");
    expect(parseSnoozeUntil("till 15:30", now, cfg)?.toISOString()).toBe("2026-12-03T20:30:00.000Z");
    expect(parseSnoozeUntil("tomorrow", now, cfg)?.toISOString()).toBe("2026-12-04T11:00:00.000Z");
    expect(parseSnoozeUntil("9am", now, cfg)?.toISOString()).toBe("2026-12-04T14:00:00.000Z"); // already past → tomorrow
    expect(parseSnoozeUntil("whenever", now, cfg)).toBeUndefined();
  });
});
