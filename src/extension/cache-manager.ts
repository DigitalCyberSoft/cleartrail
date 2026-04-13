import { LRUCache } from '../core/cache';
import type { CacheEntry } from '../core/types';

const DEBOUNCE_MS = 500;

/**
 * Wraps LRUCache with chrome.storage.local persistence.
 * Debounces saves to avoid thrashing storage on rapid navigations.
 */
export class CacheManager<V> {
  private cache: LRUCache<V>;
  private storageKey: string;
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;
  private hits = 0;
  private misses = 0;

  constructor(storageKey: string, maxSize: number, ttlMs: number) {
    this.storageKey = storageKey;
    this.cache = new LRUCache<V>(maxSize, ttlMs);
  }

  async load(): Promise<void> {
    const stored = await chrome.storage.local.get(this.storageKey);
    const data = stored[this.storageKey] as [string, CacheEntry<V>][] | undefined;
    if (data && Array.isArray(data)) {
      this.cache.fromEntries(data);
    }
  }

  get(key: string): V | undefined {
    const val = this.cache.get(key);
    if (val !== undefined) {
      this.hits++;
    } else {
      this.misses++;
    }
    return val;
  }

  set(key: string, value: V): void {
    this.cache.set(key, value);
    this.debounceSave();
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }

  get size(): number {
    return this.cache.size;
  }

  get hitRate(): number {
    const total = this.hits + this.misses;
    return total === 0 ? 0 : this.hits / total;
  }

  getStats() {
    return { size: this.cache.size, hits: this.hits, misses: this.misses, hitRate: this.hitRate };
  }

  async clear(): Promise<void> {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    await chrome.storage.local.remove(this.storageKey);
  }

  async forceSave(): Promise<void> {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    await chrome.storage.local.set({
      [this.storageKey]: this.cache.entries(),
    });
  }

  private debounceSave(): void {
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = setTimeout(() => {
      this.forceSave().catch(() => {});
      this.saveTimeout = null;
    }, DEBOUNCE_MS);
  }
}
