import { NextResponse } from "next/server";
import { env } from "@/src/config/env";
import { safeEqual } from "./hash";

export function json(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}

export function unauthorized(reason = "unauthorized"): NextResponse {
  return NextResponse.json({ error: reason }, { status: 401 });
}

export function badRequest(reason: string): NextResponse {
  return NextResponse.json({ error: reason }, { status: 400 });
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
export function isCronAuthorized(req: Request): boolean {
  const secret = env().CRON_SECRET;
  if (!secret) return env().NODE_ENV !== "production";
  const header = req.headers.get("authorization") ?? "";
  return safeEqual(header, `Bearer ${secret}`);
}

/** Shared-secret header used by Claude Code hooks and other personal tools. */
export function hasSharedSecret(req: Request, headerName: string, secret: string | undefined): boolean {
  if (!secret) return false;
  const provided = req.headers.get(headerName) ?? "";
  return safeEqual(provided, secret);
}
