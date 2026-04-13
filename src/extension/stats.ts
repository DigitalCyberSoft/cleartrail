const STATS_KEY = 'cleartrail_stats';

interface Stats {
  urlsCleaned: number;
  paramStripped: number;
  dnrRuleMatches: number;
  shortenersExpanded: number;
  lastCleanedAt: number;
}

const DEFAULT_STATS: Stats = {
  urlsCleaned: 0,
  paramStripped: 0,
  dnrRuleMatches: 0,
  shortenersExpanded: 0,
  lastCleanedAt: 0,
};

let current: Stats = { ...DEFAULT_STATS };

export async function loadStats(): Promise<Stats> {
  const stored = await chrome.storage.local.get(STATS_KEY);
  current = (stored[STATS_KEY] as Stats) || { ...DEFAULT_STATS };
  return current;
}

export function recordClean(paramsRemoved: number): void {
  current.urlsCleaned++;
  current.paramStripped += paramsRemoved;
  current.lastCleanedAt = Date.now();
  saveStats();
}

export function recordDnrMatch(): void {
  current.dnrRuleMatches++;
  saveStats();
}

export function recordExpansion(): void {
  current.shortenersExpanded++;
  saveStats();
}

export function getStats(): Stats {
  return { ...current };
}

export async function resetStats(): Promise<void> {
  current = { ...DEFAULT_STATS };
  await chrome.storage.local.set({ [STATS_KEY]: current });
}

function saveStats(): void {
  chrome.storage.local.set({ [STATS_KEY]: current }).catch(() => {});
}

/**
 * Register onRuleMatchedDebug listener.
 * Only fires in unpacked extensions (dev mode). Chrome silently ignores it
 * in packed/published extensions, so this is safe to always call.
 */
export function registerDnrDebugListener(): void {
  // @ts-expect-error -- onRuleMatchedDebug only exists with declarativeNetRequestFeedback
  if (!chrome.declarativeNetRequest?.onRuleMatchedDebug) return;

  // @ts-expect-error
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(
    (info: { request: { url: string; tabId: number }; rule: { ruleId: number; rulesetId: string } }) => {
      recordDnrMatch();
      console.log(`[Clear Trail] DNR Layer 1 match:`);
      console.log(`  URL:     ${info.request.url}`);
      console.log(`  Rule ID: ${info.rule.ruleId} (${info.rule.rulesetId})`);
    }
  );

  console.log('[Clear Trail] DNR debug listener registered (dev mode)');
}
