type Entry<T> = { items: T[]; updatedAt: number; retryAt: number; failed: boolean };
// lastSuccessAt is the time of the last successful load (null if never); it is
// reporting metadata only and does not change freshness or fallback decisions.
export type FeedCacheResult<T> = { items: T[]; failed: boolean; stale: boolean; lastSuccessAt: number | null };
const lastSuccess = (entry?: Entry<unknown>) => (entry?.updatedAt ? entry.updatedAt : null);

export const FEED_TIMEOUT_MS = 12000;
// How long last-good stories survive without a successful refresh.
const LAST_GOOD_MS = 6 * 60 * 60 * 1000;
// The longest a reader's request waits for a feed it has no usable copy of.
const WAIT_BUDGET_MS = 5000;

// An attempt that ran this far past its own timeout was paused with the instance.
export const isInterrupted = (durationMs: number) => durationMs > FEED_TIMEOUT_MS + 5000;

function errorCode(error: unknown): string {
  const failure = error as { code?: unknown; cause?: { code?: unknown } } | null;
  return String(failure?.cause?.code ?? failure?.code ?? "");
}

// Socket closed or reset and other network causes. DNS, TLS and HTTP status
// failures do not match.
export function isConnectionError(error: unknown): boolean {
  return /^(ECONNREFUSED|ECONNRESET|ECONNABORTED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE)$|^UND_ERR/.test(errorCode(error));
}

// A reset or closed socket, as when a pooled one died while the instance was
// idle. Retrying a timeout or a refusal would only double the reader's wait.
export function isDeadSocketError(error: unknown): boolean {
  return /^(ECONNRESET|ECONNABORTED|EPIPE|UND_ERR_SOCKET|UND_ERR_CLOSED)$/.test(errorCode(error));
}

// Per-feed last-good values prevent one failed publisher from removing its
// stories. One pending fetch is shared even by explicit concurrent refreshes.
export function createFeedCache<T>(now: () => number = Date.now) {
  const entries = new Map<string, Entry<T>>();
  const pending = new Map<string, Promise<FeedCacheResult<T>>>();
  const isUsable = (entry: Entry<T>) => now() - entry.updatedAt <= LAST_GOOD_MS;
  const cachedResult = (entry: Entry<T>): FeedCacheResult<T> => {
    const alive = isUsable(entry);
    return { items: alive ? entry.items : [], failed: entry.failed, stale: Boolean(alive && entry.failed && entry.items.length), lastSuccessAt: lastSuccess(entry) };
  };
  return {
    // A read that is not `fresh` never waits when a last-good copy exists: it
    // returns that copy and refreshes in the background. `defer` receives the
    // refresh so the caller can keep it alive after its response. A caller with
    // `defer` also stops waiting for a feed with no usable copy after 5s.
    // `load(true)` asks for a retry on a fresh connection.
    async read(key: string, load: (freshConnection?: boolean) => Promise<T[]>, fresh = false, defer?: (task: Promise<unknown>) => void): Promise<FeedCacheResult<T>> {
      const current = entries.get(key);
      if (current && now() < current.retryAt && (current.failed || !fresh)) return cachedResult(current);
      // Anyone can force a refresh, so a feed loaded in the last 20s is not refetched.
      if (fresh && current?.updatedAt && now() - current.updatedAt <= 20000) return cachedResult(current);
      let request = pending.get(key);
      if (!request) {
        request = (async () => {
          let startedAt = now();
          try {
            const items = await load().catch((error: unknown) => {
              if (!isDeadSocketError(error)) throw error;
              startedAt = now();
              return load(true);
            });
            if (!items.length) throw new Error("empty-feed");
            const entry = { items, updatedAt: now(), retryAt: now() + 90000, failed: false };
            entries.set(key, entry);
            return { items, failed: false, stale: false, lastSuccessAt: entry.updatedAt };
          } catch {
            const usable = current && isUsable(current);
            // An interrupted attempt is still reported (its copy is flagged
            // stale), but it says nothing about the publisher: no retry delay.
            const retryAt = isInterrupted(now() - startedAt) ? 0 : now() + 15000;
            const entry = { items: usable ? current.items : [], updatedAt: current?.updatedAt ?? 0, retryAt, failed: true };
            entries.set(key, entry);
            return { items: entry.items, failed: true, stale: Boolean(usable && entry.items.length), lastSuccessAt: lastSuccess(entry) };
          } finally { pending.delete(key); }
        })();
        pending.set(key, request);
      }
      if (current?.items.length && isUsable(current)) {
        if (fresh) return request;
        defer?.(request);
        return cachedResult(current);
      }
      // Without `defer` (newsletter, briefing) a late load would be lost: wait for it.
      if (!defer) return request;
      defer(request);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const overBudget = new Promise<FeedCacheResult<T>>((resolve) => {
        timer = setTimeout(() => resolve({ items: [], failed: true, stale: false, lastSuccessAt: lastSuccess(current) }), WAIT_BUDGET_MS);
      });
      return Promise.race([request, overBudget]).finally(() => clearTimeout(timer));
    },
  };
}
