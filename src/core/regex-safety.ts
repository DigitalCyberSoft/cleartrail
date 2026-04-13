import { ReDoSPatternError, RuleCompilationError } from './errors';

const MAX_PATTERN_LENGTH = 2048;

/**
 * Compile a regex pattern with safety checks against ReDoS.
 * Used for all runtime-loaded and user-supplied rules.
 *
 * Ported from Unalix's _safe_compile().
 */
export function safeCompile(pattern: string, flags: string = ''): RegExp {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw new ReDoSPatternError(pattern, MAX_PATTERN_LENGTH);
  }
  try {
    return new RegExp(pattern, flags);
  } catch (e) {
    throw new RuleCompilationError(
      `Invalid regex pattern: ${(e as Error).message}`,
      pattern
    );
  }
}

/**
 * Compile a regex pattern without length checks.
 * Used only for bundled, pre-vetted rulesets.
 */
export function trustedCompile(pattern: string, flags: string = ''): RegExp {
  try {
    return new RegExp(pattern, flags);
  } catch (e) {
    throw new RuleCompilationError(
      `Invalid regex pattern: ${(e as Error).message}`,
      pattern
    );
  }
}

/**
 * Wrap a ClearURLs rule name into a full regex pattern.
 *
 * Rule "utm_source" becomes:
 *   (%(?:26|23)|&|^)utm_source(?:(?:=|%3[Dd])[^&]*)
 *
 * This handles:
 * - Percent-encoded separators (%26 for &, %23 for #)
 * - Literal & separator
 * - Start-of-string anchor for first parameter
 * - Optional =value with percent-encoded = (%3D)
 *
 * Ported from Unalix's coreutils.py line 52.
 */
export function wrapRulePattern(rule: string): string {
  return `(%(?:26|23)|&|^)${rule}(?:(?:=|%3[Dd])[^&]*)`;
}

/**
 * Wrap a ClearURLs redirection pattern.
 * Appends .* to match everything after the redirect target.
 *
 * Ported from Unalix's coreutils.py line 88.
 */
export function wrapRedirectionPattern(redirection: string): string {
  return `${redirection}.*`;
}
