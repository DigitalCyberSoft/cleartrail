const STATS_KEY = 'cleartrail_stats';

interface Stats {
  urlsCleaned: number;
  paramStripped: number;
  shortenersExpanded: number;
  lastCleanedAt: number;
}

const DEFAULT_STATS: Stats = {
  urlsCleaned: 0,
  paramStripped: 0,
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
