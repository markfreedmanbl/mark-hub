import { hmacSha256Hex, safeEqual } from "@/src/lib/hash";

/**
 * Slack request signing (v0). `rawBody` must be the exact bytes Slack sent.
 * Rejects requests older than 5 minutes to stop replays.
 */
export function verifySlackSignature(
  signingSecret: string,
  rawBody: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  now: Date = new Date(),
): boolean {
  if (!timestampHeader || !signatureHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(now.getTime() / 1000 - ts) > 60 * 5) return false;
  const expected = `v0=${hmacSha256Hex(signingSecret, `v0:${timestampHeader}:${rawBody}`)}`;
  return safeEqual(expected, signatureHeader);
}
