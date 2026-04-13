import type { RawRuleset, ValidationResult, DeltaReport } from './types';
import { safeCompile, wrapRulePattern, wrapRedirectionPattern } from './regex-safety';

const LIMITS = {
  maxJsonBytes: 5 * 1024 * 1024,  // 5MB
  maxProviders: 500,
  maxRulesPerProvider: 200,
  maxTotalRules: 5000,
  deltaProviderThreshold: 0.3,    // 30% added/removed
  deltaRuleThreshold: 0.5,        // 50% changed within one provider
};

const VALID_PROVIDER_KEYS = new Set([
  'urlPattern', 'completeProvider', 'forceRedirection',
  'rules', 'rawRules', 'referralMarketing', 'redirections', 'exceptions',
]);

/**
 * Validate a raw ruleset JSON before accepting it as an update.
 * Checks schema, size limits, regex compilation, and optionally delta from previous version.
 */
export function validateRuleset(
  json: string,
  previous?: RawRuleset
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let providerCount = 0;
  let totalRuleCount = 0;

  // Size check
  const byteSize = new TextEncoder().encode(json).length;
  if (byteSize > LIMITS.maxJsonBytes) {
    errors.push(`JSON size ${byteSize} bytes exceeds limit of ${LIMITS.maxJsonBytes}`);
    return { valid: false, errors, warnings, providerCount: 0, totalRuleCount: 0 };
  }

  // Parse
  let ruleset: RawRuleset;
  try {
    ruleset = JSON.parse(json);
  } catch (e) {
    errors.push(`Invalid JSON: ${(e as Error).message}`);
    return { valid: false, errors, warnings, providerCount: 0, totalRuleCount: 0 };
  }

  // Schema: top-level providers object
  if (!ruleset.providers || typeof ruleset.providers !== 'object' || Array.isArray(ruleset.providers)) {
    errors.push('Missing or invalid top-level "providers" object');
    return { valid: false, errors, warnings, providerCount: 0, totalRuleCount: 0 };
  }

  const providerNames = Object.keys(ruleset.providers);
  providerCount = providerNames.length;

  if (providerCount > LIMITS.maxProviders) {
    errors.push(`Provider count ${providerCount} exceeds limit of ${LIMITS.maxProviders}`);
    return { valid: false, errors, warnings, providerCount, totalRuleCount: 0 };
  }

  // Validate each provider
  for (const name of providerNames) {
    const provider = ruleset.providers[name]!;

    // Check for unexpected keys
    for (const key of Object.keys(provider)) {
      if (!VALID_PROVIDER_KEYS.has(key)) {
        warnings.push(`Provider "${name}" has unexpected key: ${key}`);
      }
    }

    // urlPattern is required
    if (!provider.urlPattern || typeof provider.urlPattern !== 'string') {
      errors.push(`Provider "${name}" missing or invalid urlPattern`);
      continue;
    }

    // Validate urlPattern compiles
    try {
      safeCompile(provider.urlPattern);
    } catch (e) {
      errors.push(`Provider "${name}" urlPattern failed to compile: ${(e as Error).message}`);
      continue;
    }

    // Validate rule arrays
    const ruleArrays = ['rules', 'rawRules', 'referralMarketing', 'redirections', 'exceptions'] as const;
    for (const field of ruleArrays) {
      const arr = provider[field];
      if (arr === undefined) continue;
      if (!Array.isArray(arr)) {
        errors.push(`Provider "${name}" field "${field}" is not an array`);
        continue;
      }
      if (arr.length > LIMITS.maxRulesPerProvider) {
        errors.push(`Provider "${name}" field "${field}" has ${arr.length} rules, exceeds limit of ${LIMITS.maxRulesPerProvider}`);
        continue;
      }

      // Check each pattern compiles
      for (const pattern of arr) {
        if (typeof pattern !== 'string') {
          errors.push(`Provider "${name}" field "${field}" contains non-string value`);
          continue;
        }
        try {
          if (field === 'rules' || field === 'referralMarketing') {
            safeCompile(wrapRulePattern(pattern));
          } else if (field === 'redirections') {
            safeCompile(wrapRedirectionPattern(pattern));
          } else {
            safeCompile(pattern);
          }
        } catch (e) {
          errors.push(`Provider "${name}" ${field} pattern "${pattern.slice(0, 50)}" failed: ${(e as Error).message}`);
        }
      }

      if (field === 'rules' || field === 'rawRules' || field === 'referralMarketing') {
        totalRuleCount += arr.length;
      }
    }

    // Boolean fields type check
    if (provider.completeProvider !== undefined && typeof provider.completeProvider !== 'boolean') {
      warnings.push(`Provider "${name}" completeProvider is not boolean`);
    }
    if (provider.forceRedirection !== undefined && typeof provider.forceRedirection !== 'boolean') {
      warnings.push(`Provider "${name}" forceRedirection is not boolean`);
    }
  }

  if (totalRuleCount > LIMITS.maxTotalRules) {
    errors.push(`Total rule count ${totalRuleCount} exceeds limit of ${LIMITS.maxTotalRules}`);
  }

  // Delta validation (if previous version provided)
  if (previous && errors.length === 0) {
    const delta = computeDelta(previous, ruleset);
    if (delta.flagged) {
      warnings.push(
        `Large delta detected: ${delta.addedPercent.toFixed(0)}% providers added, ` +
        `${delta.removedPercent.toFixed(0)}% removed, ${delta.providersChanged.length} changed`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    providerCount,
    totalRuleCount,
  };
}

/**
 * Compare two rulesets and produce a delta report.
 */
export function computeDelta(previous: RawRuleset, current: RawRuleset): DeltaReport {
  const prevNames = new Set(Object.keys(previous.providers));
  const currNames = new Set(Object.keys(current.providers));

  const added = [...currNames].filter((n) => !prevNames.has(n));
  const removed = [...prevNames].filter((n) => !currNames.has(n));
  const common = [...currNames].filter((n) => prevNames.has(n));

  const changed: string[] = [];
  for (const name of common) {
    const prev = previous.providers[name]!;
    const curr = current.providers[name]!;
    const prevRuleCount = (prev.rules?.length ?? 0) + (prev.rawRules?.length ?? 0) + (prev.referralMarketing?.length ?? 0);
    const currRuleCount = (curr.rules?.length ?? 0) + (curr.rawRules?.length ?? 0) + (curr.referralMarketing?.length ?? 0);

    if (prevRuleCount > 0) {
      const diff = Math.abs(currRuleCount - prevRuleCount) / prevRuleCount;
      if (diff > LIMITS.deltaRuleThreshold) {
        changed.push(name);
      }
    } else if (currRuleCount > 0) {
      changed.push(name);
    }
  }

  const base = Math.max(prevNames.size, 1);
  const addedPercent = (added.length / base) * 100;
  const removedPercent = (removed.length / base) * 100;

  return {
    providersAdded: added,
    providersRemoved: removed,
    providersChanged: changed,
    addedPercent,
    removedPercent,
    flagged: addedPercent > LIMITS.deltaProviderThreshold * 100 || removedPercent > LIMITS.deltaProviderThreshold * 100,
  };
}
