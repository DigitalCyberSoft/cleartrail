/**
 * Offline DNR rule generator.
 * Reads all ruleset JSON files and generates static_dnr_rules.json.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { compileFromJSON } from '../src/core/compile-rules';
import { generateDNRRules } from '../src/core/generate-dnr';
import type { RawRuleset } from '../src/core/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const DATA = resolve(ROOT, 'data/rulesets');
const OUT = resolve(ROOT, 'rules');

const RULESET_FILES = [
  'clearurls.json',
  'unalix.json',
  'unalix_extended.json',
  'cleartrail.json',
];

function main() {
  console.log('Generating DNR rules from rulesets...\n');

  const rulesets: RawRuleset[] = RULESET_FILES.map((file) => {
    const path = resolve(DATA, file);
    const json = readFileSync(path, 'utf-8');
    const parsed = JSON.parse(json) as RawRuleset;
    console.log(`  Loaded ${file}: ${Object.keys(parsed.providers).length} providers`);
    return parsed;
  });

  const compiled = compileFromJSON(rulesets);
  console.log(`\n  Total compiled providers: ${compiled.providers.length}`);

  const { rules, report } = generateDNRRules(compiled);
  console.log(`\n  DNR Rules generated:`);
  console.log(`    removeParams: ${report.removeParamRules} param names`);
  console.log(`    regexRedirect: ${report.regexRedirectRules} redirect rules`);
  console.log(`    deferred to Layer 2: ${report.deferredToLayer2.length} rules`);
  console.log(`    total DNR rules: ${report.totalRules}`);

  if (report.deferredToLayer2.length > 0) {
    console.log(`\n  Deferred rules (handled by service worker):`);
    for (const d of report.deferredToLayer2.slice(0, 20)) {
      console.log(`    - ${d}`);
    }
    if (report.deferredToLayer2.length > 20) {
      console.log(`    ... and ${report.deferredToLayer2.length - 20} more`);
    }
  }

  mkdirSync(OUT, { recursive: true });
  const outPath = resolve(OUT, 'static_dnr_rules.json');
  writeFileSync(outPath, JSON.stringify(rules, null, 2));
  console.log(`\n  Written to: ${outPath}`);
  console.log(`  File size: ${(readFileSync(outPath).length / 1024).toFixed(1)} KB`);
}

main();
