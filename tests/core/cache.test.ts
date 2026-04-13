import { LRUCache } from '../../src/core/cache';

describe('LRUCache', () => {
  it('stores and retrieves values', () => {
    const cache = new LRUCache<string>(10, 60_000);
    cache.set('a', 'hello');
    expect(cache.get('a')).toBe('hello');
  });

  it('returns undefined for missing keys', () => {
    const cache = new LRUCache<string>(10, 60_000);
    expect(cache.get('missing')).toBeUndefined();
  });

  it('evicts oldest entry when at capacity', () => {
    const cache = new LRUCache<number>(3, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    cache.set('d', 4); // should evict 'a'

    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
    expect(cache.get('d')).toBe(4);
    expect(cache.size).toBe(3);
  });

  it('moves accessed entries to end (LRU)', () => {
    const cache = new LRUCache<number>(3, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);

    cache.get('a'); // touch 'a', making 'b' the oldest

    cache.set('d', 4); // should evict 'b', not 'a'
    expect(cache.get('a')).toBe(1);
    expect(cache.get('b')).toBeUndefined();
  });

  it('expires entries past TTL', () => {
    const cache = new LRUCache<string>(10, 100); // 100ms TTL
    cache.set('fast', 'value');

    // Manually age the entry
    const entries = cache.entries();
    entries[0]![1].createdAt = Date.now() - 200;
    cache.fromEntries(entries);

    expect(cache.get('fast')).toBeUndefined();
  });

  it('serializes and deserializes', () => {
    const cache = new LRUCache<string>(10, 60_000);
    cache.set('x', 'one');
    cache.set('y', 'two');

    const data = cache.entries();

    const restored = new LRUCache<string>(10, 60_000);
    restored.fromEntries(data);

    expect(restored.get('x')).toBe('one');
    expect(restored.get('y')).toBe('two');
    expect(restored.size).toBe(2);
  });

  it('filters expired entries on fromEntries', () => {
    const cache = new LRUCache<string>(10, 100);
    const old: [string, { value: string; createdAt: number }][] = [
      ['stale', { value: 'old', createdAt: Date.now() - 500 }],
      ['fresh', { value: 'new', createdAt: Date.now() }],
    ];
    cache.fromEntries(old);
    expect(cache.get('stale')).toBeUndefined();
    expect(cache.get('fresh')).toBe('new');
    expect(cache.size).toBe(1);
  });

  it('trims to maxSize on fromEntries', () => {
    const cache = new LRUCache<string>(2, 60_000);
    const data: [string, { value: string; createdAt: number }][] = [
      ['a', { value: '1', createdAt: Date.now() }],
      ['b', { value: '2', createdAt: Date.now() }],
      ['c', { value: '3', createdAt: Date.now() }],
    ];
    cache.fromEntries(data);
    expect(cache.size).toBe(2);
  });

  it('has() returns false for expired entries', () => {
    const cache = new LRUCache<string>(10, 100);
    cache.set('x', 'val');
    const entries = cache.entries();
    entries[0]![1].createdAt = Date.now() - 200;
    cache.fromEntries(entries);
    expect(cache.has('x')).toBe(false);
  });

  it('delete removes entry', () => {
    const cache = new LRUCache<string>(10, 60_000);
    cache.set('a', 'val');
    expect(cache.delete('a')).toBe(true);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.delete('nonexistent')).toBe(false);
  });

  it('clear empties cache', () => {
    const cache = new LRUCache<string>(10, 60_000);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
