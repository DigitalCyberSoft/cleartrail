import { compileFromJSON } from '../core/compile-rules';
import { generateDNRRules } from '../core/generate-dnr';
import type { RawRuleset, DNRGenerationReport } from '../core/types';

let lastReport: DNRGenerationReport | null = null;

/**
 * Install dynamic DNR rules from compiled rulesets.
 * Replaces all existing dynamic rules atomically.
 *
 * Chrome's RE2 engine has a 2KB compiled-regex memory limit per rule.
 * If any regex rule exceeds this, Chrome rejects the entire batch.
 * We handle this by trying the full batch first, then falling back
 * to installing rules individually, skipping any that fail.
 */
export async function installDynamicRules(rulesets: RawRuleset[]): Promise<DNRGenerationReport> {
  const compiled = compileFromJSON(rulesets);
  const { rules, report } = generateDNRRules(compiled);

  // Get existing dynamic rule IDs to remove
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((r) => r.id);

  // Try atomic install first
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: rules as chrome.declarativeNetRequest.Rule[],
    });
  } catch {
    // Batch failed (likely a regex rule exceeds Chrome's 2KB RE2 limit).
    // Fall back to installing one rule at a time, skipping failures.
    console.warn('[Clear Trail] Batch DNR install failed, falling back to individual installation');

    // Clear existing first
    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    }

    let installed = 0;
    let skipped = 0;
    for (const rule of rules) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: [],
          addRules: [rule as chrome.declarativeNetRequest.Rule],
        });
        installed++;
      } catch {
        skipped++;
        console.warn(`[Clear Trail] Skipped DNR rule ${rule.id} (regex too complex for RE2)`);
      }
    }
    console.log(`[Clear Trail] DNR individual install: ${installed} installed, ${skipped} skipped`);
  }

  lastReport = report;
  console.log(
    `[Clear Trail] DNR rules installed: ${report.removeParamRules} params, ` +
    `${report.regexRedirectRules} redirects, ${report.deferredToLayer2.length} deferred`
  );

  return report;
}

export function getLastReport(): DNRGenerationReport | null {
  return lastReport;
}
