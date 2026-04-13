import { validateRuleset, computeDelta } from '../../src/core/validate-ruleset';
import type { RawRuleset } from '../../src/core/types';

describe('validateRuleset', () => {
  const validJson = JSON.stringify({
    providers: {
      test: {
        urlPattern: '.*',
        rules: ['utm_source'],
      },
    },
  });

  it('accepts valid rulesets', () => {
    const result = validateRuleset(validJson);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.providerCount).toBe(1);
  });

  it('rejects invalid JSON', () => {
    const result = validateRuleset('not json {{{');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('Invalid JSON');
  });

  it('rejects JSON without providers object', () => {
    const result = validateRuleset(JSON.stringify({ rules: [] }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('providers');
  });

  it('rejects oversized JSON', () => {
    // Pad with a huge urlPattern comment-like field to exceed 5MB
    const padding = 'x'.repeat(5 * 1024 * 1024);
    const huge = `{"providers":{"test":{"urlPattern":".*"}},"_pad":"${padding}"}`;
    expect(new TextEncoder().encode(huge).length).toBeGreaterThan(5 * 1024 * 1024);
    const result = validateRuleset(huge);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('size');
  });

  it('rejects too many providers', () => {
    const providers: Record<string, { urlPattern: string }> = {};
    for (let i = 0; i < 501; i++) {
      providers[`p${i}`] = { urlPattern: '.*' };
    }
    const result = validateRuleset(JSON.stringify({ providers }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('Provider count');
  });

  it('rejects provider with missing urlPattern', () => {
    const result = validateRuleset(JSON.stringify({
      providers: { bad: { rules: ['test'] } },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('urlPattern');
  });

  it('rejects provider with invalid regex in urlPattern', () => {
    const result = validateRuleset(JSON.stringify({
      providers: { bad: { urlPattern: '(unclosed' } },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('compile');
  });

  it('rejects invalid regex in rules', () => {
    const result = validateRuleset(JSON.stringify({
      providers: { bad: { urlPattern: '.*', rules: ['(broken'] } },
    }));
    expect(result.valid).toBe(false);
  });

  it('rejects too many rules per provider', () => {
    const rules = Array.from({ length: 201 }, (_, i) => `param${i}`);
    const result = validateRuleset(JSON.stringify({
      providers: { big: { urlPattern: '.*', rules } },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('exceeds limit');
  });

  it('rejects patterns exceeding 2048 chars (ReDoS)', () => {
    const result = validateRuleset(JSON.stringify({
      providers: { evil: { urlPattern: 'a'.repeat(2049) } },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('compile');
  });

  it('warns about unexpected keys', () => {
    const result = validateRuleset(JSON.stringify({
      providers: { test: { urlPattern: '.*', unknownField: true } },
    }));
    expect(result.valid).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain('unexpected key');
  });

  it('rejects total rules exceeding 5000', () => {
    const providers: Record<string, { urlPattern: string; rules: string[] }> = {};
    for (let i = 0; i < 30; i++) {
      providers[`p${i}`] = {
        urlPattern: '.*',
        rules: Array.from({ length: 200 }, (_, j) => `param_${i}_${j}`),
      };
    }
    const result = validateRuleset(JSON.stringify({ providers }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('Total rule count'))).toBe(true);
  });
});

describe('computeDelta', () => {
  const previous: RawRuleset = {
    providers: {
      a: { urlPattern: '.*', rules: ['x', 'y'] },
      b: { urlPattern: '.*', rules: ['z'] },
      c: { urlPattern: '.*', rules: ['w'] },
    },
  };

  it('detects added providers', () => {
    const current: RawRuleset = {
      providers: {
        ...previous.providers,
        d: { urlPattern: '.*', rules: ['new'] },
      },
    };
    const delta = computeDelta(previous, current);
    expect(delta.providersAdded).toContain('d');
    expect(delta.providersRemoved).toHaveLength(0);
  });

  it('detects removed providers', () => {
    const current: RawRuleset = {
      providers: {
        a: previous.providers['a']!,
      },
    };
    const delta = computeDelta(previous, current);
    expect(delta.providersRemoved).toContain('b');
    expect(delta.providersRemoved).toContain('c');
  });

  it('flags when >30% of providers added', () => {
    const current: RawRuleset = {
      providers: {
        ...previous.providers,
        d: { urlPattern: '.*' },
        e: { urlPattern: '.*' },
      },
    };
    const delta = computeDelta(previous, current);
    // 2 added out of 3 original = 66%
    expect(delta.flagged).toBe(true);
  });

  it('does not flag small changes', () => {
    const current: RawRuleset = {
      providers: {
        a: { urlPattern: '.*', rules: ['x', 'y', 'extra'] },
        b: previous.providers['b']!,
        c: previous.providers['c']!,
      },
    };
    const delta = computeDelta(previous, current);
    expect(delta.flagged).toBe(false);
  });

  it('detects changed providers (>50% rule count change)', () => {
    const current: RawRuleset = {
      providers: {
        a: { urlPattern: '.*', rules: ['x', 'y', 'z', 'w', 'v'] }, // 2→5 = 150% increase
        b: previous.providers['b']!,
        c: previous.providers['c']!,
      },
    };
    const delta = computeDelta(previous, current);
    expect(delta.providersChanged).toContain('a');
  });
});
