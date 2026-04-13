import type {
  RawRuleset,
  CompiledProvider,
  CompiledRuleset,
  CompiledRule,
  SerializedRuleset,
  SerializedProvider,
} from './types';
import { safeCompile, trustedCompile, wrapRulePattern, wrapRedirectionPattern } from './regex-safety';

type Compiler = (pattern: string, flags?: string) => RegExp;

/**
 * Compile ClearURLs JSON rulesets into ready-to-use CompiledRuleset.
 * For bundled/pre-vetted rulesets (no length check).
 */
export function compileFromJSON(
  rulesets: RawRuleset[],
  ignoredProviders?: Set<string>
): CompiledRuleset {
  return compileAll(rulesets, trustedCompile, ignoredProviders);
}

/**
 * Compile user-supplied rulesets with safety checks.
 * Applies ReDoS length limits to all patterns.
 */
export function compileFromUserDict(
  rulesets: RawRuleset[],
  ignoredProviders?: Set<string>
): CompiledRuleset {
  return compileAll(rulesets, safeCompile, ignoredProviders);
}

function compileAll(
  rulesets: RawRuleset[],
  compile: Compiler,
  ignoredProviders?: Set<string>
): CompiledRuleset {
  const providers: CompiledProvider[] = [];

  for (const ruleset of rulesets) {
    for (const [name, raw] of Object.entries(ruleset.providers)) {
      if (ignoredProviders?.has(name)) continue;

      const urlPattern = compile(raw.urlPattern);

      // Rules and referralMarketing need 'g' flag so .replace() removes ALL matches,
      // not just the first. Python's re.sub() is global by default; JS's .replace() is not.
      const rules: CompiledRule[] = (raw.rules ?? []).map((rule) => ({
        pattern: compile(wrapRulePattern(rule), 'g'),
        source: rule,
      }));

      const rawRules: CompiledRule[] = (raw.rawRules ?? []).map((rule) => ({
        pattern: compile(rule, 'g'),
        source: rule,
      }));

      const referralMarketing: CompiledRule[] = (raw.referralMarketing ?? []).map((rule) => ({
        pattern: compile(wrapRulePattern(rule), 'g'),
        source: rule,
      }));

      const redirections: CompiledRule[] = (raw.redirections ?? []).map((rule) => ({
        pattern: compile(wrapRedirectionPattern(rule)),
        source: rule,
      }));

      const exceptions: CompiledRule[] = (raw.exceptions ?? []).map((rule) => ({
        pattern: compile(rule),
        source: rule,
      }));

      providers.push({
        name,
        urlPattern,
        urlPatternSource: raw.urlPattern,
        rules,
        rawRules,
        referralMarketing,
        redirections,
        exceptions,
        completeProvider: raw.completeProvider ?? false,
        allowParams: raw.allowParams ?? [],
      });
    }
  }

  return {
    providers,
    compiledAt: new Date().toISOString(),
  };
}

/**
 * Serialize a compiled ruleset for storage.
 * Stores regex source strings, not RegExp objects.
 */
export function serializeRuleset(ruleset: CompiledRuleset): SerializedRuleset {
  return {
    providers: ruleset.providers.map((p): SerializedProvider => ({
      name: p.name,
      urlPatternSource: p.urlPatternSource,
      rules: p.rules.map((r) => r.source),
      rawRules: p.rawRules.map((r) => r.source),
      referralMarketing: p.referralMarketing.map((r) => r.source),
      redirections: p.redirections.map((r) => r.source),
      exceptions: p.exceptions.map((r) => r.source),
      completeProvider: p.completeProvider,
      allowParams: p.allowParams,
    })),
    compiledAt: ruleset.compiledAt,
  };
}

/**
 * Deserialize a stored ruleset back into compiled form.
 * Uses safeCompile (with length limits) because storage could be tampered with.
 */
export function deserializeRuleset(serialized: SerializedRuleset): CompiledRuleset {
  return {
    providers: serialized.providers.map((p): CompiledProvider => ({
      name: p.name,
      urlPattern: safeCompile(p.urlPatternSource),
      urlPatternSource: p.urlPatternSource,
      rules: p.rules.map((s) => ({
        pattern: safeCompile(wrapRulePattern(s), 'g'),
        source: s,
      })),
      rawRules: p.rawRules.map((s) => ({
        pattern: safeCompile(s, 'g'),
        source: s,
      })),
      referralMarketing: p.referralMarketing.map((s) => ({
        pattern: safeCompile(wrapRulePattern(s), 'g'),
        source: s,
      })),
      redirections: p.redirections.map((s) => ({
        pattern: safeCompile(wrapRedirectionPattern(s)),
        source: s,
      })),
      exceptions: p.exceptions.map((s) => ({
        pattern: safeCompile(s),
        source: s,
      })),
      completeProvider: p.completeProvider,
      allowParams: p.allowParams,
    })),
    compiledAt: serialized.compiledAt,
  };
}
