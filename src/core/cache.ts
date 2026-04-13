import type { CacheEntry } from './types';

/**
 * Generic LRU cache with TTL expiration.
 * Pure data structure -- no Chrome deps. The extension layer handles persistence.
 */
export class LRUCache<V> {
  private map: Map<string, CacheEntry<V>>;
  private readonly maxSize: number;
  private readonly ttlMs: number;

  constructor(maxSize: number, ttlMs: number) {
    this.map = new Map();
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;

    if (Date.now() - entry.createdAt > this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }

    // Move to end (most recently used)
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    // Delete first so re-insertion moves to end
    this.map.delete(key);

    // Evict oldest if at capacity
    if (this.map.size >= this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest);
      }
    }

    this.map.set(key, { value, createdAt: Date.now() });
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: string): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  /** Serialize for persistence. Includes expired entries (filtered on load). */
  entries(): [string, CacheEntry<V>][] {
    return Array.from(this.map.entries());
  }

  /** Restore from persisted data. Filters expired entries. */
  fromEntries(data: [string, CacheEntry<V>][]): void {
    this.map.clear();
    const now = Date.now();
    for (const [key, entry] of data) {
      if (now - entry.createdAt <= this.ttlMs) {
        this.map.set(key, entry);
      }
    }
    // Trim to maxSize (keep newest)
    while (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest);
      }
    }
  }
}
