
type Bucket = { count: number; resetAt: number };
const g = globalThis as unknown as { __recurlaRate?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (g.__recurlaRate ??= new Map());

/**
 * Fixed-window in-memory rate limiter (per process). Good enough for a
 * single VPS / MVP; swap for Redis when running multiple instances.
 */
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { allowed: boolean; retryAfterSecs: number } {
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSecs: 0 };
  }
  if (b.count >= limit) {
    return { allowed: false, retryAfterSecs: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  }
  b.count += 1;
  return { allowed: true, retryAfterSecs: 0 };
}

export function resetRateLimits(): void {
  buckets.clear();
}
