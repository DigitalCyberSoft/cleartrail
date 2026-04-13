import { validateRuleset } from '../core/validate-ruleset';
import { compileFromJSON, serializeRuleset } from '../core/compile-rules';
import { installDynamicRules } from './dnr-manager';
import type { RawRuleset, SerializedRuleset } from '../core/types';

const CLEARURLS_URL = 'https://rules2.clearurls.xyz/data.minify.json';
const SHORTENER_URL = 'https://raw.githubusercontent.com/PeterDaveHello/url-shorteners/master/list';
const FETCH_TIMEOUT = 15_000;
const ALARM_NAME = 'cleartrail_rule_update';
const UPDATE_INTERVAL_MINUTES = 7 * 24 * 60; // 7 days

/**
 * Schedule weekly automatic rule updates.
 */
export function scheduleUpdates(): void {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: UPDATE_INTERVAL_MINUTES });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      updateRules().catch((e) => console.error('[Clear Trail] Update failed:', e));
    }
  });
}

/**
 * Fetch, validate, compile, and install updated rules.
 * Rolls back to previous version if validation or compilation fails.
 */
export async function updateRules(): Promise<{ success: boolean; message: string }> {
  console.log('[Clear Trail] Starting rule update...');

  // Fetch ClearURLs rules
  let clearurlsRuleset: RawRuleset | null = null;
  try {
    const response = await fetch(CLEARURLS_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
    });
    if (response.ok) {
      const json = await response.text();

      // Validate before accepting
      const stored = await chrome.storage.local.get('previousClearurlsRuleset');
      const previous = stored.previousClearurlsRuleset as RawRuleset | undefined;

      const validation = validateRuleset(json, previous);
      if (!validation.valid) {
        console.warn('[Clear Trail] Ruleset validation failed:', validation.errors);
        await chrome.storage.local.set({
          lastUpdateStatus: { success: false, reason: validation.errors.join('; '), at: Date.now() },
        });
        return { success: false, message: `Validation failed: ${validation.errors[0]}` };
      }

      if (validation.warnings.length > 0) {
        console.warn('[Clear Trail] Ruleset warnings:', validation.warnings);
      }

      clearurlsRuleset = JSON.parse(json) as RawRuleset;

      // Store as previous for next delta check
      await chrome.storage.local.set({ previousClearurlsRuleset: clearurlsRuleset });
    }
  } catch (e) {
    console.warn('[Clear Trail] ClearURLs fetch failed:', (e as Error).message);
  }

  // Fetch shortener domains
  try {
    const response = await fetch(SHORTENER_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
    });
    if (response.ok) {
      const text = await response.text();
      const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
      const MAX_SHORTENER_DOMAINS = 10_000;

      const domains = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#') && DOMAIN_PATTERN.test(l));

      if (domains.length > MAX_SHORTENER_DOMAINS) {
        console.warn(`[Clear Trail] Shortener list too large (${domains.length}), capping at ${MAX_SHORTENER_DOMAINS}`);
        domains.length = MAX_SHORTENER_DOMAINS;
      }

      if (domains.length > 0) {
        await chrome.storage.local.set({
          shortenerDomains: domains,
          shortenerDomainsUpdatedAt: Date.now(),
        });
        console.log(`[Clear Trail] Updated shortener domains: ${domains.length}`);
      }
    }
  } catch (e) {
    console.warn('[Clear Trail] Shortener fetch failed:', (e as Error).message);
  }

  // Recompile and install
  if (clearurlsRuleset) {
    try {
      // Load bundled rulesets that don't get updated remotely
      const bundled = await chrome.storage.local.get('bundledRulesets');
      const otherRulesets = (bundled.bundledRulesets as RawRuleset[]) || [];

      const allRulesets = [clearurlsRuleset, ...otherRulesets];
      const report = await installDynamicRules(allRulesets);

      // Cache compiled form
      const compiled = compileFromJSON(allRulesets);
      const serialized = serializeRuleset(compiled);
      await chrome.storage.local.set({
        cachedCompiledRuleset: serialized,
        lastUpdateStatus: { success: true, at: Date.now(), providers: compiled.providers.length },
      });

      console.log('[Clear Trail] Rules updated successfully');
      return { success: true, message: `Updated: ${report.removeParamRules} params, ${report.regexRedirectRules} redirects` };
    } catch (e) {
      console.error('[Clear Trail] Compilation/installation failed, rolling back:', (e as Error).message);
      await chrome.storage.local.set({
        lastUpdateStatus: { success: false, reason: (e as Error).message, at: Date.now(), rolledBack: true },
      });
      return { success: false, message: `Rollback: ${(e as Error).message}` };
    }
  }

  return { success: false, message: 'No updated rulesets fetched' };
}
