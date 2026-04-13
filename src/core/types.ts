// ── Result types ────────────────────────────────────────────────────

export interface CleanResult {
  url: string;
  original: string;
  removed: RemovedParam[];
  redirected: boolean;
  actions: string[];
}

export interface RemovedParam {
  key: string;
  value: string;
  reason: 'rule' | 'referral' | 'rawRule';
  provider: string;
}

// ── Compiled rule types ─────────────────────────────────────────────

export interface CompiledRule {
  pattern: RegExp;
  source: string; // original string, kept for serialization
}

export interface CompiledProvider {
  name: string;
  urlPattern: RegExp;
  urlPatternSource: string;
  rules: CompiledRule[];
  rawRules: CompiledRule[];
  referralMarketing: CompiledRule[];
  redirections: CompiledRule[];
  exceptions: CompiledRule[];
  completeProvider: boolean;
  /** Clear Trail extension: keep ONLY these params, remove everything else. */
  allowParams: string[];
}

export interface CompiledRuleset {
  providers: CompiledProvider[];
  compiledAt: string;
}

// ── Serialized form (for chrome.storage.local) ──────────────────────

export interface SerializedProvider {
  name: string;
  urlPatternSource: string;
  rules: string[];
  rawRules: string[];
  referralMarketing: string[];
  redirections: string[];
  exceptions: string[];
  completeProvider: boolean;
  allowParams: string[];
}

export interface SerializedRuleset {
  providers: SerializedProvider[];
  compiledAt: string;
}

// ── Raw ClearURLs JSON format ───────────────────────────────────────

export interface RawProvider {
  urlPattern: string;
  completeProvider?: boolean;
  forceRedirection?: boolean;
  rules?: string[];
  rawRules?: string[];
  referralMarketing?: string[];
  redirections?: string[];
  exceptions?: string[];
  /** Clear Trail extension: keep ONLY these params, remove everything else. */
  allowParams?: string[];
}

export interface RawRuleset {
  providers: Record<string, RawProvider>;
}

// ── Cleaning options ────────────────────────────────────────────────

export interface CleanOptions {
  stripEmpty: boolean;
  stripDuplicates: boolean;
  ignoreRules: boolean;
  ignoreExceptions: boolean;
  ignoreRedirections: boolean;
  ignoreReferralMarketing: boolean;
  ignoreRawRules: boolean;
  whitelist: string[];
}

export const DEFAULT_CLEAN_OPTIONS: CleanOptions = {
  stripEmpty: true,
  stripDuplicates: false,
  ignoreRules: false,
  ignoreExceptions: false,
  ignoreRedirections: false,
  ignoreReferralMarketing: false,
  ignoreRawRules: false,
  whitelist: [],
};

// ── DNR types ───────────────────────────────────────────────────────

export interface DNRRule {
  id: number;
  priority: number;
  action: {
    type: 'redirect';
    redirect: {
      transform?: {
        queryTransform?: {
          removeParams: string[];
        };
      };
      regexSubstitution?: string;
    };
  };
  condition: {
    urlFilter?: string;
    regexFilter?: string;
    resourceTypes: string[];
    requestDomains?: string[];
  };
}

export interface DNRGenerationReport {
  removeParamRules: number;
  regexRedirectRules: number;
  deferredToLayer2: string[];
  totalRules: number;
}

// ── Cache types ─────────────────────────────────────────────────────

export interface CacheEntry<V> {
  value: V;
  createdAt: number;
}

// ── Validation types ────────────────────────────────────────────────

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  providerCount: number;
  totalRuleCount: number;
}

export interface DeltaReport {
  providersAdded: string[];
  providersRemoved: string[];
  providersChanged: string[];
  addedPercent: number;
  removedPercent: number;
  flagged: boolean;
}

// ── Homograph types ─────────────────────────────────────────────────

export interface HomographResult {
  isSuspicious: boolean;
  domain: string;
  normalized: string;
  target: string | null;
  confusableChars: ConfusableChar[];
}

export interface ConfusableChar {
  position: number;
  char: string;
  looksLike: string;
  script: string;
}
