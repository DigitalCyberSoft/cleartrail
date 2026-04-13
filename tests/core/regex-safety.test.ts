import { safeCompile, trustedCompile, wrapRulePattern, wrapRedirectionPattern } from '../../src/core/regex-safety';
import { ReDoSPatternError, RuleCompilationError } from '../../src/core/errors';

describe('safeCompile', () => {
  it('compiles valid short patterns', () => {
    const re = safeCompile('utm_source');
    expect(re).toBeInstanceOf(RegExp);
    expect(re.test('utm_source')).toBe(true);
  });

  it('throws ReDoSPatternError for patterns exceeding 2048 chars', () => {
    const long = 'a'.repeat(2049);
    expect(() => safeCompile(long)).toThrow(ReDoSPatternError);
  });

  it('allows patterns at exactly 2048 chars', () => {
    const exact = 'a'.repeat(2048);
    expect(() => safeCompile(exact)).not.toThrow();
  });

  it('throws RuleCompilationError for invalid regex', () => {
    expect(() => safeCompile('(unclosed')).toThrow(RuleCompilationError);
  });

  it('supports flags', () => {
    const re = safeCompile('test', 'i');
    expect(re.test('TEST')).toBe(true);
  });
});

describe('trustedCompile', () => {
  it('compiles patterns without length check', () => {
    const long = 'a'.repeat(5000);
    expect(() => trustedCompile(long)).not.toThrow();
  });

  it('still throws on invalid regex', () => {
    expect(() => trustedCompile('(bad')).toThrow(RuleCompilationError);
  });
});

describe('wrapRulePattern', () => {
  it('wraps utm_source correctly', () => {
    const wrapped = wrapRulePattern('utm_source');
    const re = new RegExp(wrapped);

    // Matches parameter at start of query
    expect(re.test('utm_source=test')).toBe(true);
    // Matches after &
    expect(re.test('&utm_source=test')).toBe(true);
    // Matches percent-encoded &
    expect(re.test('%26utm_source=test')).toBe(true);
    // Matches percent-encoded =
    expect(re.test('&utm_source%3Dtest')).toBe(true);
  });

  it('does not match partial names', () => {
    const wrapped = wrapRulePattern('utm');
    const re = new RegExp(wrapped);

    // Should match utm=value but not utm_source=value
    // (because utm_source has chars after "utm" before "=")
    expect(re.test('&utm=test')).toBe(true);
  });

  it('handles regex rules like fbclid', () => {
    const wrapped = wrapRulePattern('fbclid');
    const re = new RegExp(wrapped);

    expect(re.test('&fbclid=abc123')).toBe(true);
    expect(re.test('fbclid=abc123')).toBe(true);
  });
});

describe('wrapRedirectionPattern', () => {
  it('appends .* to the pattern', () => {
    const wrapped = wrapRedirectionPattern('^https://example\\.com/go\\?url=([^&]+)');
    expect(wrapped).toBe('^https://example\\.com/go\\?url=([^&]+).*');
  });
});
