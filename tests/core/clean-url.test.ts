import { cleanUrl } from '../../src/core/clean-url';
import { compileFromJSON } from '../../src/core/compile-rules';
import { InvalidUrlError, TooManyRedirectsError } from '../../src/core/errors';
import type { RawRuleset } from '../../src/core/types';

const GLOBAL_RULES: RawRuleset = {
  providers: {
    global: {
      urlPattern: '.*',
      rules: ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid'],
      referralMarketing: ['tag', 'ref'],
    },
  },
};

const AMAZON_RULES: RawRuleset = {
  providers: {
    amazon: {
      urlPattern: '^https?:\\/\\/(?:[a-z0-9-]+\\.)*?amazon',
      rules: ['psc', 'ref_', 'pd_rd_w', 'pf_rd_p'],
      rawRules: ['\\/ref=[^/?]+'],
      referralMarketing: ['tag'],
      exceptions: ['^https?:\\/\\/(?:[a-z0-9-]+\\.)*?amazon(?:\\.[a-z]+)+\\/gp\\/video'],
    },
  },
};

const REDIRECT_RULES: RawRuleset = {
  providers: {
    redirector: {
      urlPattern: '^https?:\\/\\/redirect\\.example\\.com',
      redirections: ['^https?:\\/\\/redirect\\.example\\.com\\/go\\?url=([^&]+)'],
    },
  },
};

function compile(...rulesets: RawRuleset[]) {
  return compileFromJSON(rulesets).providers;
}

describe('cleanUrl', () => {
  describe('basic parameter removal', () => {
    it('removes utm parameters', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/page?utm_source=twitter&utm_medium=social&id=123', providers);
      expect(result.url).toBe('https://example.com/page?id=123');
      expect(result.removed.length).toBe(2);
    });

    it('removes fbclid', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/?fbclid=abc123&q=search', providers);
      expect(result.url).toBe('https://example.com/?q=search');
    });

    it('removes gclid', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/?gclid=xyz&page=1', providers);
      expect(result.url).toBe('https://example.com/?page=1');
    });

    it('preserves URLs with no tracking params', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/page?id=123&q=test', providers);
      expect(result.url).toBe('https://example.com/page?id=123&q=test');
      expect(result.removed.length).toBe(0);
    });

    it('handles URLs with no query string', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/page', providers);
      expect(result.url).toBe('https://example.com/page');
    });
  });

  describe('referral marketing', () => {
    it('removes affiliate tags', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/?tag=affiliate123&product=abc', providers);
      expect(result.url).toBe('https://example.com/?product=abc');
      expect(result.removed[0]!.reason).toBe('referral');
    });
  });

  describe('raw rules (path cleaning)', () => {
    it('removes Amazon /ref= from path', () => {
      const providers = compile(AMAZON_RULES);
      const result = cleanUrl('https://www.amazon.com/dp/B00XYZ/ref=sr_1_1?psc=1', providers);
      expect(result.url).toContain('/dp/B00XYZ');
      expect(result.url).not.toContain('/ref=');
    });
  });

  describe('exceptions', () => {
    it('skips cleaning for excepted URLs', () => {
      const providers = compile(AMAZON_RULES);
      const result = cleanUrl('https://www.amazon.com/gp/video?psc=1&tag=test', providers);
      // Exception matches, so params should be preserved
      expect(result.url).toContain('psc=1');
    });
  });

  describe('redirections', () => {
    it('extracts redirect target', () => {
      const providers = compile(REDIRECT_RULES);
      const result = cleanUrl(
        'https://redirect.example.com/go?url=https%3A%2F%2Freal-site.com%2Fpage',
        providers
      );
      expect(result.url).toBe('https://real-site.com/page');
      expect(result.redirected).toBe(true);
    });
  });

  describe('whitelist', () => {
    it('skips whitelisted domains', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl(
        'https://example.com/?utm_source=test&fbclid=abc',
        providers,
        { whitelist: ['example.com'] }
      );
      expect(result.url).toContain('utm_source=test');
      expect(result.url).toContain('fbclid=abc');
    });

    it('matches subdomains against whitelist', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl(
        'https://sub.example.com/?utm_source=test',
        providers,
        { whitelist: ['example.com'] }
      );
      expect(result.url).toContain('utm_source=test');
    });
  });

  describe('options flags', () => {
    it('ignoreRules preserves rule-matched params', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl(
        'https://example.com/?utm_source=test&tag=aff',
        providers,
        { ignoreRules: true }
      );
      expect(result.url).toContain('utm_source=test');
      // referralMarketing should still work
      expect(result.url).not.toContain('tag=aff');
    });

    it('ignoreReferralMarketing preserves referral params', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl(
        'https://example.com/?utm_source=test&tag=aff',
        providers,
        { ignoreReferralMarketing: true }
      );
      expect(result.url).not.toContain('utm_source=test');
      expect(result.url).toContain('tag=aff');
    });
  });

  describe('local URLs', () => {
    it('skips cleaning for localhost', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('http://localhost:3000/app?utm_source=test&ref=header', providers);
      expect(result.url).toContain('utm_source=test');
      expect(result.url).toContain('ref=header');
      expect(result.removed.length).toBe(0);
    });

    it('skips cleaning for private IPs', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('http://192.168.1.1/admin?fbclid=abc&id=1', providers);
      expect(result.url).toContain('fbclid=abc');
      expect(result.removed.length).toBe(0);
    });

    it('skips cleaning for 127.0.0.1', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('http://127.0.0.1:8080/api?ref=header&utm_source=x', providers);
      expect(result.url).toContain('ref=header');
      expect(result.url).toContain('utm_source=x');
    });
  });

  describe('error handling', () => {
    it('throws InvalidUrlError for garbage input', () => {
      const providers = compile(GLOBAL_RULES);
      expect(() => cleanUrl('not a url at all', providers)).toThrow(InvalidUrlError);
    });
  });

  describe('fragment cleaning', () => {
    it('removes tracking params from fragments', () => {
      const providers = compile(GLOBAL_RULES);
      const result = cleanUrl('https://example.com/page#utm_source=test&section=intro', providers);
      expect(result.url).toContain('#section=intro');
      expect(result.url).not.toContain('utm_source');
    });
  });

  describe('allowParams (Clear Trail extension)', () => {
    const YOUTUBE_RULES: RawRuleset = {
      providers: {
        youtube_allowlist: {
          urlPattern: '^https?:\\/\\/(?:[a-z0-9-]+\\.)*?(?:youtube\\.com|youtu\\.be)',
          allowParams: ['v', 't', 'list', 'index', 'feature', 'start'],
        },
      },
    };

    it('keeps only allowed params, removes everything else', () => {
      const providers = compile(YOUTUBE_RULES);
      const result = cleanUrl(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abc&pp=def&t=42&tracking=xyz',
        providers
      );
      expect(result.url).toContain('v=dQw4w9WgXcQ');
      expect(result.url).toContain('t=42');
      expect(result.url).not.toContain('si=');
      expect(result.url).not.toContain('pp=');
      expect(result.url).not.toContain('tracking=');
    });

    it('preserves all params when all are allowed', () => {
      const providers = compile(YOUTUBE_RULES);
      const result = cleanUrl(
        'https://www.youtube.com/watch?v=abc&t=10',
        providers
      );
      expect(result.url).toBe('https://www.youtube.com/watch?v=abc&t=10');
      expect(result.removed.length).toBe(0);
    });

    it('does not apply to non-matching domains', () => {
      const providers = compile(YOUTUBE_RULES);
      const result = cleanUrl(
        'https://example.com/?si=abc&pp=def',
        providers
      );
      // YouTube allowlist shouldn't touch example.com
      expect(result.url).toContain('si=abc');
      expect(result.url).toContain('pp=def');
    });
  });
});
