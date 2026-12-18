interface CacheNode<V> {
  readonly expiresAtMs: number;
  readonly value: V;
}

/**
 * Memory-bounded TTL LRU cache backed by ES Map insertion order.
 */
export class BoundedTtlCache<K, V> {
  private readonly store = new Map<K, CacheNode<V>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;

  public constructor(maxEntries: number, defaultTtlMs: number) {
    this.maxEntries = Math.max(1, maxEntries);
    this.defaultTtlMs = Math.max(1, defaultTtlMs);
  }

  public getFresh(key: K, nowMs = Date.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (nowMs >= entry.expiresAtMs) {
      return undefined;
    }
    // Refresh recency for true LRU eviction.
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  public getStale(key: K): V | undefined {
    return this.store.get(key)?.value;
  }

  public set(key: K, value: V, ttlMs = this.defaultTtlMs, nowMs = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      expiresAtMs: nowMs + ttlMs,
      value
    });
  }
}

/**
 * Coalesces concurrent identical async fetches into one in-flight upstream request.
 */
export class SingleFlightCoalescer<K, V> {
  private readonly inFlight = new Map<K, Promise<V>>();

  public run(key: K, task: () => Promise<V>): Promise<V> {
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const promise = task().finally(() => {
      if (this.inFlight.get(key) === promise) {
        this.inFlight.delete(key);
      }
    });
    this.inFlight.set(key, promise);
    return promise;
  }
}
