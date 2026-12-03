import "@/src/lib/bootstrap";
import { after } from "next/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "@/src/config/env";
import { ingest } from "@/src/intake";
import { json, unauthorized } from "@/src/lib/http";
import { log } from "@/src/lib/logger";
import { gmailAdapter } from "@/src/sources/gmail";
import { startPipelines } from "@/src/workflows/dispatch";

export const runtime = "nodejs";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/** Pub/Sub push subscriptions can sign requests with an OIDC token; we require it. */
async function verifyPubSubToken(req: Request): Promise<boolean> {
  const audience = env().GMAIL_PUBSUB_AUDIENCE;
  if (!audience) return env().NODE_ENV !== "production";
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) return false;
  try {
    await jwtVerify(token, GOOGLE_JWKS, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience });
    return true;
  } catch (e) {
    log.warn("pubsub token rejected", { error: String(e) });
    return false;
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!(await verifyPubSubToken(req))) return unauthorized("bad pubsub token");
  const body = (await req.json().catch(() => ({}))) as unknown;
  after(async () => {
    try {
      const events = await gmailAdapter.normalise(body);
      const res = await ingest(events);
      await startPipelines(res.created.map((i) => i.id));
    } catch (e) {
      log.error("gmail intake failed", { error: String(e) });
    }
  });
  return json({ ok: true });
}
