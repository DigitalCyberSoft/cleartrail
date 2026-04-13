import * as esbuild from 'esbuild';
import { cpSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist');

async function build() {
  // Bundle service worker
  await esbuild.build({
    entryPoints: [resolve(ROOT, 'src/extension/service-worker.ts')],
    bundle: true,
    outfile: resolve(DIST, 'service-worker.js'),
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: false,
    sourcemap: true,
  });

  // Bundle options page
  await esbuild.build({
    entryPoints: [resolve(ROOT, 'src/options/options.ts')],
    bundle: true,
    outfile: resolve(DIST, 'options/options.js'),
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: false,
    sourcemap: true,
  });

  // Copy static assets
  mkdirSync(resolve(DIST, 'options'), { recursive: true });
  cpSync(resolve(ROOT, 'src/options/options.html'), resolve(DIST, 'options/options.html'));
  cpSync(resolve(ROOT, 'src/options/options.css'), resolve(DIST, 'options/options.css'));

  console.log('Build complete.');
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
