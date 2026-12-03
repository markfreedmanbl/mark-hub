import "@/src/lib/bootstrap";
import { after } from "next/server";
import { env } from "@/src/config/env";
import { ingest } from "@/src/intake";
import { json, unauthorized } from "@/src/lib/http";
import { log } from "@/src/lib/logger";
import { notionAdapter, verifyNotionSignature } from "@/src/sources/notion";
import { startPipelines } from "@/src/workflows/dispatch";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  const body = JSON.parse(raw || "{}") as { verification_token?: string };
  // First delivery after creating the subscription: Notion sends the token to store as NOTION_WEBHOOK_SECRET.
  if (body.verification_token) {
    log.warn("Notion webhook verification token received; set NOTION_WEBHOOK_SECRET", { verification_token: body.verification_token });
    return json({ ok: true });
  }
  const secret = env().NOTION_WEBHOOK_SECRET;
  if (!secret) return unauthorized("NOTION_WEBHOOK_SECRET not set");
  if (!verifyNotionSignature(secret, raw, req.headers.get("x-notion-signature"))) return unauthorized("bad notion signature");
  after(async () => {
    try {
      const events = await notionAdapter.normalise(body);
      const res = await ingest(events);
      await startPipelines(res.created.map((i) => i.id));
    } catch (e) {
      log.error("notion intake failed", { error: String(e) });
    }
  });
  return json({ ok: true });
}
