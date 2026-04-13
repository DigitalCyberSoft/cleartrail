const whitelist = document.getElementById('whitelist') as HTMLTextAreaElement;
const shortenerToggle = document.getElementById('shortener-toggle') as HTMLInputElement;
const btnSave = document.getElementById('btn-save') as HTMLButtonElement;
const btnClearCaches = document.getElementById('btn-clear-caches') as HTMLButtonElement;
const btnUpdateRules = document.getElementById('btn-update-rules') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;

// Stat elements
const statProviders = document.getElementById('stat-providers')!;
const statDnrParams = document.getElementById('stat-dnr-params')!;
const statLastUpdate = document.getElementById('stat-last-update')!;
const statCacheUnshortener = document.getElementById('stat-cache-unshortener')!;
const statCacheCleaning = document.getElementById('stat-cache-cleaning')!;
const statUrlsCleaned = document.getElementById('stat-urls-cleaned')!;
const statParamsStripped = document.getElementById('stat-params-stripped')!;
const statDnrMatches = document.getElementById('stat-dnr-matches')!;
const statShortenersExpanded = document.getElementById('stat-shorteners-expanded')!;

document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await loadStats();
});

async function loadSettings() {
  const sync = await chrome.storage.sync.get({ whitelist: [], shortenerExpansion: false });
  whitelist.value = (sync.whitelist as string[]).join('\n');
  shortenerToggle.checked = sync.shortenerExpansion as boolean;
}

async function loadStats() {
  // Get stats from service worker
  try {
    const response = await chrome.runtime.sendMessage({ action: 'getStats' });
    if (response) {
      statUrlsCleaned.textContent = String(response.stats?.urlsCleaned ?? 0);
      statParamsStripped.textContent = String(response.stats?.paramStripped ?? 0);
      statDnrMatches.textContent = String(response.stats?.dnrRuleMatches ?? 0);
      statShortenersExpanded.textContent = String(response.stats?.shortenersExpanded ?? 0);
      statCacheUnshortener.textContent = String(response.caches?.unshortener?.size ?? 0);
      statCacheCleaning.textContent = String(response.caches?.cleaning?.size ?? 0);
    }
  } catch {
    // Service worker might not be ready
  }

  // Get update status
  try {
    const status = await chrome.runtime.sendMessage({ action: 'getUpdateStatus' });
    if (status?.at) {
      statLastUpdate.textContent = new Date(status.at).toLocaleDateString();
      if (status.providers) {
        statProviders.textContent = String(status.providers);
      }
    }
  } catch {}

  // Get DNR rule count
  try {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    // Count total removeParams across all rules
    let paramCount = 0;
    for (const rule of rules) {
      const params = (rule.action as any)?.redirect?.transform?.queryTransform?.removeParams;
      if (params) paramCount += params.length;
    }
    statDnrParams.textContent = String(paramCount || rules.length);
  } catch {}
}

btnSave.addEventListener('click', async () => {
  const domains = whitelist.value
    .split('\n')
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(l));

  await chrome.storage.sync.set({
    whitelist: domains,
    shortenerExpansion: shortenerToggle.checked,
  });

  showStatus('Settings saved', 'success');
});

btnClearCaches.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'clearCaches' });
  showStatus('Caches cleared', 'success');
  await loadStats();
});

btnUpdateRules.addEventListener('click', async () => {
  btnUpdateRules.disabled = true;
  btnUpdateRules.textContent = 'Updating...';
  showStatus('Updating rules...', 'info');

  try {
    const result = await chrome.runtime.sendMessage({ action: 'updateRules' });
    showStatus(result?.success ? result.message : `Update failed: ${result?.message}`, result?.success ? 'success' : 'error');
    await loadStats();
  } catch (e) {
    showStatus('Update failed', 'error');
  } finally {
    btnUpdateRules.disabled = false;
    btnUpdateRules.textContent = 'Update Rules Now';
  }
});

function showStatus(msg: string, type: 'success' | 'error' | 'info') {
  statusEl.textContent = msg;
  statusEl.style.color = type === 'error' ? '#ef4444' : type === 'success' ? '#22c55e' : '#8b8d98';
  setTimeout(() => { statusEl.textContent = ''; }, 4000);
}
