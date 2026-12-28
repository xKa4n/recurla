/**
 * Retries idempotent RPC reads/broadcasts when a public RPC endpoint throttles
 * (HTTP 429) or briefly fails. Used by the relayer, the checkout-confirm flow
 * and the test helpers so the public devnet RPC works reliably.
 */
export function isRetryableRpcError(e: unknown): boolean {
  const msg = e instanceof Error ? `${e.message} ${(e as { cause?: unknown }).cause ?? ""}` : String(e);
  return /429|Too Many Requests|fetch failed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|502|503|504|timeout/i.test(msg);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function withRpcRetry<T>(fn: () => Promise<T>, tries = 5, baseDelayMs = 1200): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i === tries - 1 || !isRetryableRpcError(e)) throw e;
      await sleep(baseDelayMs * (i + 1));
    }
  }
  throw lastErr;
}
