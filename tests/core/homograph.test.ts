import { detectHomograph } from '../../src/core/homograph';

describe('detectHomograph', () => {
  it('returns null for pure ASCII domains', () => {
    expect(detectHomograph('https://google.com/search')).toBeNull();
    expect(detectHomograph('https://example.com')).toBeNull();
  });

  it('detects Cyrillic a in apple.com', () => {
    // а (U+0430) looks like Latin a
    const result = detectHomograph('https://\u0430pple.com');
    expect(result).not.toBeNull();
    expect(result!.isSuspicious).toBe(true);
    expect(result!.target).toBe('apple');
    expect(result!.confusableChars.length).toBeGreaterThan(0);
    expect(result!.confusableChars[0]!.script).toBe('Cyrillic');
  });

  it('detects Cyrillic o in google.com', () => {
    // о (U+043E) looks like Latin o
    const result = detectHomograph('https://g\u043E\u043Egle.com');
    expect(result).not.toBeNull();
    expect(result!.isSuspicious).toBe(true);
    expect(result!.target).toBe('google');
  });

  it('detects Cyrillic c and e in facebook', () => {
    // с (U+0441) looks like c, е (U+0435) looks like e
    const result = detectHomograph('https://fa\u0441\u0435book.com');
    expect(result).not.toBeNull();
    expect(result!.target).toBe('facebook');
    expect(result!.confusableChars.length).toBe(2);
  });

  it('detects Greek alpha in paypal', () => {
    // α (U+03B1) looks like Latin a
    const result = detectHomograph('https://p\u03B1ypal.com');
    expect(result).not.toBeNull();
    expect(result!.isSuspicious).toBe(true);
    expect(result!.target).toBe('paypal');
    expect(result!.confusableChars[0]!.script).toBe('Greek');
  });

  it('detects fullwidth characters', () => {
    // ａ (U+FF41) looks like Latin a
    const result = detectHomograph('https://\uFF41mazon.com');
    expect(result).not.toBeNull();
    expect(result!.target).toBe('amazon');
    expect(result!.confusableChars[0]!.script).toBe('Fullwidth');
  });

  it('returns suspicious=true even without matching a protected domain', () => {
    // Unknown domain with Cyrillic chars
    const result = detectHomograph('https://r\u0430ndom-site.com');
    expect(result).not.toBeNull();
    expect(result!.isSuspicious).toBe(true);
    expect(result!.target).toBeNull();
  });

  it('handles URLs without scheme', () => {
    const result = detectHomograph('g\u043E\u043Egle.com/path');
    expect(result).not.toBeNull();
    expect(result!.target).toBe('google');
  });
});
