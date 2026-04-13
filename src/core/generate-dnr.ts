import type { CompiledRuleset, DNRRule, DNRGenerationReport } from './types';

/**
 * Known expansions for common wildcard rules.
 * When a rule like "utm_.*" can't go into DNR removeParams (exact names only),
 * we enumerate the known concrete variants here.
 */
const WILDCARD_EXPANSIONS: Record<string, string[]> = {
  'utm_.*': [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
    'utm_id', 'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
    'utm_cid', 'utm_reader', 'utm_referrer', 'utm_name', 'utm_social',
    'utm_social-type', 'utm_place', 'utm_brand', 'utm_channel',
  ],
  'mtm_.*': ['mtm_source', 'mtm_medium', 'mtm_campaign', 'mtm_content', 'mtm_keyword', 'mtm_cid'],
  'pf_rd_.*': ['pf_rd_p', 'pf_rd_r', 'pf_rd_s', 'pf_rd_t', 'pf_rd_i', 'pf_rd_m'],
  'pd_rd_.*': ['pd_rd_w', 'pd_rd_wg', 'pd_rd_r', 'pd_rd_i'],
  'hsa_.*': [
    'hsa_cam', 'hsa_grp', 'hsa_mt', 'hsa_src', 'hsa_ad', 'hsa_acc',
    'hsa_net', 'hsa_ver', 'hsa_la', 'hsa_ol', 'hsa_tgt', 'hsa_kw',
  ],
  'trk_.*': ['trk_contact', 'trk_msg', 'trk_module', 'trk_sid'],
  'at_custom.*': ['at_custom1', 'at_custom2', 'at_custom3', 'at_custom4'],
  'cx_.*': ['cx_click', 'cx_rewrite', 'cx_artPos', 'cx_testId', 'cx_testVariant'],
  '__cft__.*': ['__cft__[0]', '__cft__'],
  'otm_.*': ['otm_source', 'otm_medium', 'otm_campaign', 'otm_content'],
  'hmb_campaign': ['hmb_campaign'],
  'hmb_medium': ['hmb_medium'],
  'hmb_source': ['hmb_source'],
  'aa_.*': ['aa_campaignid', 'aa_creativeid', 'aa_adgroupid'],
};

/**
 * Check if a rule source string is an exact param name (no regex metacharacters).
 */
function isExactName(source: string): boolean {
  return /^[a-zA-Z0-9_\-]+$/.test(source);
}

/**
 * Generate declarativeNetRequest rules from a compiled ruleset.
 *
 * Three tiers:
 * - Tier A: Exact param names → removeParams (no limit)
 * - Tier B: Expandable wildcards → enumerate known variants → removeParams
 * - Tier C: True regex → deferred to Layer 2 (service worker)
 *
 * Redirections use regexFilter + redirect action (budget: 1000).
 */
export function generateDNRRules(ruleset: CompiledRuleset): {
  rules: DNRRule[];
  report: DNRGenerationReport;
} {
  const removeParams = new Set<string>();
  const deferred: string[] = [];
  const redirectRules: DNRRule[] = [];
  let ruleId = 1;

  for (const provider of ruleset.providers) {
    // Process rules and referralMarketing
    for (const ruleList of [provider.rules, provider.referralMarketing]) {
      for (const rule of ruleList) {
        if (isExactName(rule.source)) {
          // Tier A: exact name
          removeParams.add(rule.source);
        } else if (WILDCARD_EXPANSIONS[rule.source]) {
          // Tier B: expandable
          for (const expanded of WILDCARD_EXPANSIONS[rule.source]!) {
            removeParams.add(expanded);
          }
        } else {
          // Tier C: deferred
          deferred.push(`${provider.name}:${rule.source}`);
        }
      }
    }

    // Process redirections as regexFilter rules
    for (const redir of provider.redirections) {
      // DNR regex is more limited than JS regex, but basic ClearURLs patterns work
      // The redirection source (before wrapping) is the capture pattern
      redirectRules.push({
        id: ruleId++,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: {
            regexSubstitution: '\\1',
          },
        },
        condition: {
          regexFilter: redir.source,
          resourceTypes: ['main_frame'],
        },
      });
    }
  }

  // Build the removeParams rule (one rule, all params)
  const removeParamsArray = Array.from(removeParams).sort();
  const dnrRules: DNRRule[] = [];

  if (removeParamsArray.length > 0) {
    dnrRules.push({
      id: ruleId++,
      priority: 1,
      action: {
        type: 'redirect',
        redirect: {
          transform: {
            queryTransform: {
              removeParams: removeParamsArray,
            },
          },
        },
      },
      condition: {
        urlFilter: '*',
        resourceTypes: ['main_frame'],
      },
    });
  }

  // Add redirect rules
  dnrRules.push(...redirectRules);

  return {
    rules: dnrRules,
    report: {
      removeParamRules: removeParamsArray.length,
      regexRedirectRules: redirectRules.length,
      deferredToLayer2: deferred,
      totalRules: dnrRules.length,
    },
  };
}
