import { google } from "googleapis";
import { env, requireEnv } from "@/src/config/env";

let oauth: InstanceType<typeof google.auth.OAuth2> | undefined;

/** OAuth2 client for Mark's Google account, authenticated with the long-lived refresh token. */
export function googleAuth() {
  if (!oauth) {
    oauth = new google.auth.OAuth2(requireEnv("GOOGLE_CLIENT_ID"), requireEnv("GOOGLE_CLIENT_SECRET"));
    oauth.setCredentials({ refresh_token: requireEnv("GOOGLE_REFRESH_TOKEN") });
  }
  return oauth;
}

export function googleConfigured(): boolean {
  const e = env();
  return !!(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET && e.GOOGLE_REFRESH_TOKEN);
}

/** Mark's own email, used to detect his replies. The hub allowlist email is his Google account. */
export function markEmail(): string | undefined {
  return env().HUB_ALLOWED_EMAIL?.toLowerCase();
}

/** Scopes requested when minting the refresh token (documented in SETUP.md). */
export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/calendar.events",
  "openid",
  "email",
  "profile",
];
