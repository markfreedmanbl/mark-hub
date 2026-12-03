export function minutesBetween(a: Date | string, b: Date | string): number {
  const ta = typeof a === "string" ? Date.parse(a) : a.getTime();
  const tb = typeof b === "string" ? Date.parse(b) : b.getTime();
  return (tb - ta) / 60_000;
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

export function iso(d: Date = new Date()): string {
  return d.toISOString();
}

export function truncate(s: string | undefined, max: number): string {
  if (!s) return "";
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}
