import { NextResponse } from "next/server";

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as never, init);
}

export function fail(status: number, code: string, message: string, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json({ error: { code, message, ...extra } }, { status });
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export function clientIp(req: Request): string {
  const h = req.headers;
  return (
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "local"
  );
}

export function hostOf(req: Request): string {
  const h = req.headers;
  return (h.get("x-forwarded-host") || h.get("host") || "localhost:3000").split(",")[0].trim();
}

export function protoOf(req: Request): string {
  const p = req.headers.get("x-forwarded-proto");
  if (p) return p.split(",")[0].trim();
  const host = hostOf(req);
  return host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https";
}
