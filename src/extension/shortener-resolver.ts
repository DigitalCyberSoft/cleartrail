import { isLocalUrl, validateProtocol, isSafeRedirectTarget } from '../core/url-security';
import { cleanUrl } from '../core/clean-url';
import { TooManyRedirectsError } from '../core/errors';
import type { CompiledProvider, CleanOptions } from '../core/types';
import type { CacheManager } from './cache-manager';

const MAX_HOPS = 10;
const TOTAL_TIMEOUT_MS = 8000;

/**
 * Shortener resolver with hop-by-hop validation.
 * Never uses redirect: 'follow' -- each hop is validated for SSRF and protocol safety.
 */
export function registerShortenerResolver(
  shortenerDomains: Set<string>,
  getProviders: () => CompiledProvider[],
  getOptions: () => Partial<CleanOptions>,
  unshortenerCache: CacheManager<string>,
  isEnabled: () => boolean
): void {
  chrome.webNavigation.onBeforeNavigate.addListener((details) => {
    if (details.frameId !== 0) return;
    if (!isEnabled()) return;

    let hostname: string;
    try {
      hostname = new URL(details.url).hostname.toLowerCase();
    } catch {
      return;
    }

    // Check if domain is a known shortener
    const parts = hostname.split('.');
    let isShortener = false;
    for (let i = 0; i < parts.length - 1; i++) {
      if (shortenerDomains.has(parts.slice(i).join('.'))) {
        isShortener = true;
        break;
      }
    }
    if (!isShortener) return;

    // Check cache first
    const cached = unshortenerCache.get(details.url);
    if (cached) {
      chrome.tabs.update(details.tabId, { url: cached });
      return;
    }

    // Resolve in background
    resolveShortener(details.url, details.tabId, getProviders, getOptions, unshortenerCache);
  });
}

async function resolveShortener(
  originalUrl: string,
  tabId: number,
  getProviders: () => CompiledProvider[],
  getOptions: () => Partial<CleanOptions>,
  cache: CacheManager<string>
): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TOTAL_TIMEOUT_MS);

  try {
    let currentUrl = originalUrl;
    let hops = 0;

    while (hops < MAX_HOPS) {
      // Validate before making request
      if (!isSafeRedirectTarget(currentUrl)) {
        console.warn(`[Clear Trail] Blocked unsafe redirect target: ${currentUrl}`);
        break;
      }

      let response: Response;
      try {
        response = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch (headErr) {
        // HEAD might fail; try GET
        try {
          response = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
          });
        } catch (getErr) {
          // Chrome's Private Network Access blocks fetches to private IPs
          // at the network level (TypeError: Failed to fetch). This catches
          // DNS rebinding attacks where a domain resolves to 127.0.0.1 etc.
          console.warn(`[Clear Trail] Fetch blocked (likely private network): ${currentUrl}`);
          break;
        }
      }

      // Not a redirect -- we've reached the final URL
      if (response.status < 300 || response.status >= 400) {
        break;
      }

      // Get Location header
      const location = response.headers.get('location');
      if (!location) break;

      // Resolve relative URLs
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        break;
      }

      // Validate the NEXT hop BEFORE making the request
      if (!isSafeRedirectTarget(nextUrl)) {
        console.warn(`[Clear Trail] Blocked unsafe redirect hop: ${nextUrl}`);
        break;
      }

      currentUrl = nextUrl;
      hops++;
    }

    if (hops >= MAX_HOPS) {
      console.warn(`[Clear Trail] Too many redirect hops for: ${originalUrl}`);
    }

    // Clean the final URL
    if (currentUrl !== originalUrl) {
      try {
        const providers = getProviders();
        const options = getOptions();
        const result = cleanUrl(currentUrl, providers, options);
        currentUrl = result.url;
      } catch {
        // If cleaning fails, use the unshortened URL as-is
      }

      // Cache and redirect
      cache.set(originalUrl, currentUrl);
      console.log(`[Clear Trail] Expanded shortener:`);
      console.log(`  Before: ${originalUrl}`);
      console.log(`  After:  ${currentUrl}`);
      console.log(`  Hops:   ${hops}`);
      chrome.tabs.update(tabId, { url: currentUrl });
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') {
      console.error(`[Clear Trail] Shortener resolution failed: ${(e as Error).message}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}
