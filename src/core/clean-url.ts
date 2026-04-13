import type { CompiledProvider, CompiledRule, CleanResult, CleanOptions, RemovedParam } from './types';
import { DEFAULT_CLEAN_OPTIONS } from './types';
import { InvalidUrlError, TooManyRedirectsError } from './errors';
import { validateProtocol, isLocalUrl } from './url-security';

const MAX_REDIRECT_DEPTH = 10;

/**
 * Pure URL cleaning function.
 * Implements the ClearURLs rule application order:
 *   exceptions → redirections → rules → referralMarketing → rawRules
 *
 * Also cleans URL fragments (not just query strings).
 *
 * No side effects, no Chrome dependencies.
 */
export function cleanUrl(
  urlStr: string,
  providers: CompiledProvider[],
  options: Partial<CleanOptions> = {}
): CleanResult {
  const opts: CleanOptions = { ...DEFAULT_CLEAN_OPTIONS, ...options };

  const result: CleanResult = {
    url: urlStr,
    original: urlStr,
    removed: [],
    redirected: false,
    actions: [],
  };

  // Validate input
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new InvalidUrlError(urlStr);
  }

  validateProtocol(urlStr);

  // Skip local/private addresses -- you're developing, not being tracked
  if (isLocalUrl(urlStr)) {
    return result;
  }

  // Check whitelist
  const hostname = parsed.hostname.toLowerCase();
  if (opts.whitelist.some((d) => hostname === d.toLowerCase() || hostname.endsWith('.' + d.toLowerCase()))) {
    return result;
  }

  // Iterative redirect resolution (max depth)
  let currentUrl = urlStr;
  let redirectDepth = 0;

  let changed = true;
  while (changed && redirectDepth < MAX_REDIRECT_DEPTH) {
    changed = false;

    for (const provider of providers) {
      let url: URL;
      try {
        url = new URL(currentUrl);
      } catch {
        break;
      }

      const matchTarget = `${url.protocol}//${url.hostname}`;
      if (!provider.urlPattern.test(matchTarget)) continue;

      // Check exceptions
      if (!opts.ignoreExceptions) {
        const fullUrl = url.toString();
        const excepted = provider.exceptions.some((e) => e.pattern.test(fullUrl));
        if (excepted) continue;
      }

      // Apply redirections
      if (!opts.ignoreRedirections) {
        for (const redir of provider.redirections) {
          const fullUrl = url.toString();
          const match = redir.pattern.exec(fullUrl);
          if (match?.[1]) {
            let extracted: string;
            try {
              extracted = decodeURIComponent(match[1]);
            } catch {
              extracted = match[1];
            }

            // Prepend scheme if missing
            if (!extracted.startsWith('http://') && !extracted.startsWith('https://')) {
              extracted = 'https://' + extracted;
            }

            // Validate the extracted URL: parseable, safe protocol, not local
            try {
              new URL(extracted);
              validateProtocol(extracted);
            } catch {
              continue;
            }
            if (isLocalUrl(extracted)) continue;

            currentUrl = extracted;
            result.redirected = true;
            result.actions.push(`Redirect extracted via ${provider.name}`);
            redirectDepth++;
            changed = true;
            break;
          }
        }
        if (changed) break; // restart outer loop with new URL
      }

      // Apply rules to query string
      if (!opts.ignoreRules) {
        const removedByRules = applyRulesToQuery(url, provider.rules, provider.name, 'rule');
        result.removed.push(...removedByRules);
      }

      // Apply referral marketing rules to query string
      if (!opts.ignoreReferralMarketing) {
        const removedByReferral = applyRulesToQuery(url, provider.referralMarketing, provider.name, 'referral');
        result.removed.push(...removedByReferral);
      }

      // Apply rules + referral to fragment (Facebook etc. put tracking in #)
      if (url.hash) {
        if (!opts.ignoreRules) {
          url.hash = applyRulesToFragment(url.hash, provider.rules);
        }
        if (!opts.ignoreReferralMarketing) {
          url.hash = applyRulesToFragment(url.hash, provider.referralMarketing);
        }
      }

      // Apply raw rules to path
      if (!opts.ignoreRawRules) {
        for (const rawRule of provider.rawRules) {
          const before = url.pathname;
          url.pathname = url.pathname.replace(rawRule.pattern, '');
          if (url.pathname !== before) {
            result.actions.push(`Raw rule applied: ${rawRule.source}`);
          }
        }
      }

      // Clear Trail extension: allowParams -- remove everything EXCEPT these
      if (provider.allowParams.length > 0) {
        const allowed = new Set(provider.allowParams);
        const toRemove: string[] = [];
        for (const [key, value] of url.searchParams.entries()) {
          if (!allowed.has(key)) {
            toRemove.push(key);
            result.removed.push({ key, value, reason: 'rule', provider: provider.name });
          }
        }
        for (const key of toRemove) {
          url.searchParams.delete(key);
        }
        if (toRemove.length > 0) {
          result.actions.push(`${provider.name}: kept only allowed params`);
        }
      }

      currentUrl = url.toString();
    }
  }

  if (redirectDepth >= MAX_REDIRECT_DEPTH) {
    throw new TooManyRedirectsError(urlStr, redirectDepth);
  }

  // Post-processing
  try {
    const final = new URL(currentUrl);

    if (opts.stripEmpty) {
      const toRemove: string[] = [];
      for (const [key, value] of final.searchParams.entries()) {
        if (value === '') toRemove.push(key);
      }
      for (const key of toRemove) {
        final.searchParams.delete(key);
      }
    }

    if (opts.stripDuplicates) {
      const seen = new Set<string>();
      const toRemove: { key: string; index: number }[] = [];
      let idx = 0;
      for (const [key] of final.searchParams.entries()) {
        if (seen.has(key)) {
          toRemove.push({ key, index: idx });
        }
        seen.add(key);
        idx++;
      }
      // Remove duplicates in reverse order to preserve indices
      // Rebuild search params keeping only first occurrence
      if (toRemove.length > 0) {
        const kept: [string, string][] = [];
        const seenKeys = new Set<string>();
        for (const [key, value] of final.searchParams.entries()) {
          if (!seenKeys.has(key)) {
            kept.push([key, value]);
            seenKeys.add(key);
          }
        }
        // Clear and re-add
        const searchStr = kept.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
        final.search = searchStr ? `?${searchStr}` : '';
      }
    }

    currentUrl = final.toString();
  } catch {
    // If URL can't be parsed for post-processing, return as-is
  }

  if (result.removed.length > 0) {
    const count = result.removed.length;
    result.actions.push(count <= 3
      ? `Removed: ${result.removed.map((r) => r.key).join(', ')}`
      : `Removed ${count} tracking parameters`
    );
  }

  result.url = currentUrl;
  return result;
}

/**
 * Apply compiled rules to a URL's query parameters.
 * Uses Unalix-style regex substitution on the raw query string.
 */
function applyRulesToQuery(
  url: URL,
  rules: CompiledRule[],
  providerName: string,
  reason: 'rule' | 'referral'
): RemovedParam[] {
  const removed: RemovedParam[] = [];

  if (!url.search) return removed;

  // Work on the raw query string (without leading ?)
  let query = url.search.slice(1);

  for (const rule of rules) {
    // Find params that would be removed before substitution
    const beforeParams = new URLSearchParams(query);
    const newQuery = query.replace(rule.pattern, '$1');

    if (newQuery !== query) {
      const afterParams = new URLSearchParams(newQuery);
      // Identify which params were removed
      for (const [key, value] of beforeParams.entries()) {
        if (!afterParams.has(key)) {
          removed.push({ key, value, reason, provider: providerName });
        }
      }
      query = newQuery;
    }
  }

  // Clean up leading/trailing ampersands
  query = query.replace(/^&+|&+$/g, '').replace(/&&+/g, '&');
  url.search = query ? `?${query}` : '';

  return removed;
}

/**
 * Apply compiled rules to a URL fragment.
 * Treats fragment as if it were a query string.
 */
function applyRulesToFragment(hash: string, rules: CompiledRule[]): string {
  // Strip leading #
  let fragment = hash.slice(1);
  if (!fragment) return hash;

  for (const rule of rules) {
    fragment = fragment.replace(rule.pattern, '$1');
  }

  fragment = fragment.replace(/^&+|&+$/g, '').replace(/&&+/g, '&');
  return fragment ? `#${fragment}` : '';
}
