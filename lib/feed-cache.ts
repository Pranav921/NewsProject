type Entry<T> = { items: T[]; updatedAt: number; retryAt: number; failed: boolean };
// lastSuccessAt is the time of the last successful load (null if never); it is
// reporting metadata only and does not change freshness or fallback decisions.
export type FeedCacheResult<T> = { items: T[]; failed: boolean; stale: boolean; lastSuccessAt: number | null };
const lastSuccess = (entry?: Entry<unknown>) => (entry?.updatedAt ? entry.updatedAt : null);

// Per-feed last-good values prevent one failed publisher from removing its
// stories. One pending fetch is shared even by explicit concurrent refreshes.
export function createFeedCache<T>(now: () => number = Date.now) {
  const entries = new Map<string, Entry<T>>();
  const pending = new Map<string, Promise<FeedCacheResult<T>>>();
  const cachedResult = (entry: Entry<T>): FeedCacheResult<T> => {
    const alive = now() - entry.updatedAt <= 1800000;
    return { items: alive ? entry.items : [], failed: entry.failed, stale: Boolean(alive && entry.failed && entry.items.length), lastSuccessAt: lastSuccess(entry) };
  };
  return {
    // A read that is not `fresh` never waits when a last-good copy exists: it
    // returns that copy and refreshes in the background. `defer` receives the
    // refresh so the caller can keep it alive after its response.
    async read(key: string, load: () => Promise<T[]>, fresh = false, defer?: (task: Promise<unknown>) => void): Promise<FeedCacheResult<T>> {
      const current = entries.get(key);
      if (current && now() < current.retryAt && (current.failed || !fresh)) return cachedResult(current);
      // Anyone can force a refresh, so a feed loaded in the last 20s is not refetched.
      if (fresh && current?.updatedAt && now() - current.updatedAt <= 20000) return cachedResult(current);
      let request = pending.get(key);
      if (!request) {
        request = (async () => {
          try {
            const items = await load();
            if (!items.length) throw new Error("empty-feed");
            const entry = { items, updatedAt: now(), retryAt: now() + 90000, failed: false };
            entries.set(key, entry);
            return { items, failed: false, stale: false, lastSuccessAt: entry.updatedAt };
          } catch {
            const usable = current && now() - current.updatedAt <= 1800000;
            const entry = { items: usable ? current.items : [], updatedAt: current?.updatedAt ?? 0, retryAt: now() + 15000, failed: true };
            entries.set(key, entry);
            return { items: entry.items, failed: true, stale: Boolean(usable && entry.items.length), lastSuccessAt: lastSuccess(entry) };
          } finally { pending.delete(key); }
        })();
        pending.set(key, request);
      }
      if (!fresh && current?.items.length && now() - current.updatedAt <= 1800000) {
        defer?.(request);
        return cachedResult(current);
      }
      return request;
    },
  };
}
