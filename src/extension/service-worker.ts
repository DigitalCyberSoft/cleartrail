import { compileFromJSON, deserializeRuleset } from '../core/compile-rules';
import type { CompiledProvider, CleanOptions, RawRuleset, SerializedRuleset } from '../core/types';
import { CacheManager } from './cache-manager';
import { installDynamicRules } from './dnr-manager';
import { registerNavigationCleaner } from './navigation-cleaner';
import { registerShortenerResolver } from './shortener-resolver';
import { scheduleUpdates, updateRules } from './rule-updater';
import { loadStats, registerDnrDebugListener } from './stats';

// ── State ───────────────────────────────────────────────────────────

let compiledProviders: CompiledProvider[] = [];
let shortenerDomains = new Set<string>();
let userOptions: Partial<CleanOptions> = {};

// ── Caches ──────────────────────────────────────────────────────────

const unshortenerCache = new CacheManager<string>('cache_unshortener', 500, 7 * 24 * 60 * 60_000);
const cleaningCache = new CacheManager<string>('cache_cleaning', 1000, 24 * 60 * 60_000);

// ── Accessors for navigation/shortener modules ──────────────────────

function getProviders(): CompiledProvider[] {
  return compiledProviders;
}

function getOptions(): Partial<CleanOptions> {
  return userOptions;
}

function isShortenerEnabled(): boolean {
  return userOptions.whitelist !== undefined; // placeholder -- real check below
}

// ── Initialization ──────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[Clear Trail] Installed:', details.reason);
  await initialize();

  // First rule update on install
  if (details.reason === 'install') {
    updateRules().catch((e) => console.error('[Clear Trail] Initial update failed:', e));
  }
});

chrome.runtime.onStartup.addListener(async () => {
  console.log('[Clear Trail] Startup');
  await initialize();
});

async function initialize(): Promise<void> {
  // Load caches from storage
  await Promise.all([
    unshortenerCache.load(),
    cleaningCache.load(),
    loadStats(),
  ]);

  // Load user settings
  const settings = await chrome.storage.sync.get({
    whitelist: [],
    shortenerExpansion: false,
  });
  userOptions = {
    whitelist: settings.whitelist as string[],
    stripEmpty: true,
    stripDuplicates: false,
  };

  const shortenerEnabled = settings.shortenerExpansion as boolean;

  // Load compiled providers (fast path: from cache)
  const stored = await chrome.storage.local.get(['cachedCompiledRuleset', 'shortenerDomains']);
  const cached = stored.cachedCompiledRuleset as SerializedRuleset | undefined;

  if (cached) {
    try {
      const deserialized = deserializeRuleset(cached);
      compiledProviders = deserialized.providers;
      console.log(`[Clear Trail] Loaded ${compiledProviders.length} providers from cache`);
    } catch (e) {
      console.warn('[Clear Trail] Cache deserialization failed, recompiling:', (e as Error).message);
      await compileFromBundled();
    }
  } else {
    await compileFromBundled();
  }

  // Load shortener domains
  const domains = stored.shortenerDomains as string[] | undefined;
  if (domains) {
    shortenerDomains = new Set(domains.map((d) => d.toLowerCase()));
  }

  // Register listeners
  registerNavigationCleaner(getProviders, getOptions, cleaningCache);
  registerDnrDebugListener();
  registerShortenerResolver(
    shortenerDomains,
    getProviders,
    getOptions,
    unshortenerCache,
    () => shortenerEnabled
  );

  // Schedule weekly updates
  scheduleUpdates();

  console.log('[Clear Trail] Initialized');
}

async function compileFromBundled(): Promise<void> {
  // Load bundled ruleset files via fetch (extension-local URLs)
  const files = [
    'data/rulesets/clearurls.json',
    'data/rulesets/unalix.json',
    'data/rulesets/unalix_extended.json',
    'data/rulesets/cleartrail.json',
  ];

  const rulesets: RawRuleset[] = [];
  for (const file of files) {
    try {
      const response = await fetch(chrome.runtime.getURL(file));
      if (response.ok) {
        rulesets.push(await response.json());
      }
    } catch (e) {
      console.warn(`[Clear Trail] Failed to load ${file}:`, (e as Error).message);
    }
  }

  if (rulesets.length > 0) {
    const compiled = compileFromJSON(rulesets);
    compiledProviders = compiled.providers;

    // Install DNR rules
    await installDynamicRules(rulesets);

    // Store bundled rulesets (for the updater to merge with remote updates)
    // Only store non-clearurls rulesets (clearurls gets updated remotely)
    await chrome.storage.local.set({ bundledRulesets: rulesets.slice(1) });

    console.log(`[Clear Trail] Compiled ${compiledProviders.length} providers from bundled rulesets`);
  }
}

// ── Message handling (for options page) ─────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only accept messages from our own extension
  if (sender.id !== chrome.runtime.id) return;

  if (message.action === 'getStats') {
    import('./stats').then(({ getStats }) => {
      sendResponse({
        stats: getStats(),
        caches: {
          unshortener: unshortenerCache.getStats(),
          cleaning: cleaningCache.getStats(),
        },
      });
    });
    return true;
  }

  if (message.action === 'clearCaches') {
    Promise.all([unshortenerCache.clear(), cleaningCache.clear()]).then(() => {
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.action === 'updateRules') {
    updateRules().then(sendResponse);
    return true;
  }

  if (message.action === 'getUpdateStatus') {
    chrome.storage.local.get('lastUpdateStatus').then((stored) => {
      sendResponse(stored.lastUpdateStatus || null);
    });
    return true;
  }
});

// Listen for settings changes
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') {
    if (changes['whitelist']) {
      userOptions.whitelist = changes['whitelist'].newValue as string[];
      // Clear cleaning cache when whitelist changes
      cleaningCache.clear();
    }
  }
});

console.log('[Clear Trail] Service worker loaded');
