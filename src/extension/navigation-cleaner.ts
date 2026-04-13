import { cleanUrl } from '../core/clean-url';
import { detectHomograph } from '../core/homograph';
import type { CompiledProvider, CleanOptions } from '../core/types';
import type { CacheManager } from './cache-manager';

const SKIP_SCHEMES = ['chrome:', 'chrome-extension:', 'about:', 'moz-extension:', 'edge:'];

/**
 * Layer 2 navigation cleaner.
 * Listens to webNavigation.onCommitted and cleans URLs that DNR couldn't handle
 * (regex rules, fragment tracking, platform-specific path normalization).
 */
export function registerNavigationCleaner(
  getProviders: () => CompiledProvider[],
  getOptions: () => Partial<CleanOptions>,
  cleaningCache: CacheManager<string>
): void {
  chrome.webNavigation.onCommitted.addListener((details) => {
    // Only main frame navigations
    if (details.frameId !== 0) return;

    const url = details.url;

    // Skip internal browser URLs
    if (SKIP_SCHEMES.some((s) => url.startsWith(s))) return;

    // Check cleaning cache
    const cached = cleaningCache.get(url);
    if (cached !== undefined) {
      if (cached !== url) {
        chrome.tabs.update(details.tabId, { url: cached });
      }
      return;
    }

    try {
      const providers = getProviders();
      const options = getOptions();
      const result = cleanUrl(url, providers, options);

      // Cache the result regardless of whether URL changed
      cleaningCache.set(url, result.url);

      if (result.url !== url) {
        console.log(`[Clear Trail] Cleaned URL:`);
        console.log(`  Before: ${url}`);
        console.log(`  After:  ${result.url}`);
        console.log(`  Removed: ${result.removed.map(r => `${r.key} (${r.provider})`).join(', ')}`);
        if (result.actions.length > 0) {
          console.log(`  Actions: ${result.actions.join(', ')}`);
        }
        chrome.tabs.update(details.tabId, { url: result.url });
      }

      // Homograph detection (log only for now)
      const homograph = detectHomograph(result.url);
      if (homograph?.isSuspicious) {
        console.warn(`[Clear Trail] Homograph detected: ${homograph.domain} → ${homograph.target || 'unknown target'}`);
      }
    } catch (e) {
      console.error('[Clear Trail] Navigation cleaning error:', (e as Error).message);
    }
  });
}
