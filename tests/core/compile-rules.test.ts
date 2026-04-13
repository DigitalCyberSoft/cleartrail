import { compileFromJSON, compileFromUserDict, serializeRuleset, deserializeRuleset } from '../../src/core/compile-rules';
import { ReDoSPatternError } from '../../src/core/errors';
import type { RawRuleset } from '../../src/core/types';

const SIMPLE_RULESET: RawRuleset = {
  providers: {
    testProvider: {
      urlPattern: '^https?:\\/\\/example\\.com',
      rules: ['utm_source', 'fbclid'],
      rawRules: ['\\/ref=[^/?]+'],
      referralMarketing: ['tag'],
      redirections: ['^https?:\\/\\/example\\.com\\/go\\?url=([^&]+)'],
      exceptions: ['^https?:\\/\\/example\\.com\\/keep'],
    },
  },
};

describe('compileFromJSON', () => {
  it('compiles a basic ruleset', () => {
    const compiled = compileFromJSON([SIMPLE_RULESET]);
    expect(compiled.providers.length).toBe(1);

    const p = compiled.providers[0]!;
    expect(p.name).toBe('testProvider');
    expect(p.urlPattern.test('https://example.com')).toBe(true);
    expect(p.urlPattern.test('https://other.com')).toBe(false);
    expect(p.rules.length).toBe(2);
    expect(p.rawRules.length).toBe(1);
    expect(p.referralMarketing.length).toBe(1);
    expect(p.redirections.length).toBe(1);
    expect(p.exceptions.length).toBe(1);
  });

  it('compiles rules with Unalix-style wrapping', () => {
    const compiled = compileFromJSON([SIMPLE_RULESET]);
    const utmRule = compiled.providers[0]!.rules[0]!;

    // The wrapped pattern should match utm_source in query strings
    // Note: global regex -- test via .replace() to avoid lastIndex statefulness
    expect('utm_source=test'.replace(utmRule.pattern, '')).not.toBe('utm_source=test');
    expect('&utm_source=test'.replace(utmRule.pattern, '')).not.toBe('&utm_source=test');
    expect('%26utm_source=test'.replace(utmRule.pattern, '')).not.toBe('%26utm_source=test');
  });

  it('ignores specified providers', () => {
    const compiled = compileFromJSON([SIMPLE_RULESET], new Set(['testProvider']));
    expect(compiled.providers.length).toBe(0);
  });

  it('merges multiple rulesets', () => {
    const second: RawRuleset = {
      providers: {
        otherProvider: {
          urlPattern: '.*',
          rules: ['gclid'],
        },
      },
    };
    const compiled = compileFromJSON([SIMPLE_RULESET, second]);
    expect(compiled.providers.length).toBe(2);
  });

  it('handles providers with empty rule arrays', () => {
    const minimal: RawRuleset = {
      providers: {
        empty: {
          urlPattern: '.*',
        },
      },
    };
    const compiled = compileFromJSON([minimal]);
    const p = compiled.providers[0]!;
    expect(p.rules.length).toBe(0);
    expect(p.rawRules.length).toBe(0);
    expect(p.referralMarketing.length).toBe(0);
    expect(p.redirections.length).toBe(0);
    expect(p.exceptions.length).toBe(0);
  });
});

describe('compileFromUserDict', () => {
  it('enforces pattern length limits', () => {
    const bad: RawRuleset = {
      providers: {
        evil: {
          urlPattern: 'a'.repeat(2049),
          rules: [],
        },
      },
    };
    expect(() => compileFromUserDict([bad])).toThrow(ReDoSPatternError);
  });

  it('compiles valid user rulesets', () => {
    const compiled = compileFromUserDict([SIMPLE_RULESET]);
    expect(compiled.providers.length).toBe(1);
  });
});

describe('serialization', () => {
  it('round-trips through serialize/deserialize', () => {
    const compiled = compileFromJSON([SIMPLE_RULESET]);
    const serialized = serializeRuleset(compiled);
    const restored = deserializeRuleset(serialized);

    expect(restored.providers.length).toBe(compiled.providers.length);
    const orig = compiled.providers[0]!;
    const rest = restored.providers[0]!;

    expect(rest.name).toBe(orig.name);
    expect(rest.rules.length).toBe(orig.rules.length);
    expect(rest.urlPattern.source).toBe(orig.urlPattern.source);

    // Verify the restored regex still works
    expect(rest.urlPattern.test('https://example.com')).toBe(true);
    expect(rest.rules[0]!.pattern.test('&utm_source=test')).toBe(true);
  });
});
