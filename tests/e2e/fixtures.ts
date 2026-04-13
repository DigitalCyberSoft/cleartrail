/**
 * Shared E2E test fixtures for Clear Trail extension testing.
 *
 * Provides browser launch helpers, service worker access, and a local test server.
 * Follows the pattern from apollo-reader's test infrastructure.
 *
 * Requires Chrome for Testing:
 *   npx @puppeteer/browsers install chrome@stable
 */

import { chromium, BrowserContext } from '@playwright/test';
import path from 'path';
import fs from 'fs';
import http from 'http';

// Extension root (where manifest.json lives). After build, dist/ has the bundled
// service worker but the manifest, data/, rules/, and icons/ are at the root.
export const EXTENSION_PATH = path.join(__dirname, '../..');
export const FIXTURES_DIR = path.join(__dirname, '../fixtures');

// ── Test server ─────────────────────────────────────────────────────

let _server: http.Server | null = null;
let _serverPort = 0;

/**
 * Start a local HTTP server that serves test fixture pages.
 * Content scripts and webNavigation don't fire on file:// URLs.
 */
export async function startTestServer(): Promise<string> {
  if (_server) return `http://127.0.0.1:${_serverPort}`;

  return new Promise((resolve) => {
    _server = http.createServer((req, res) => {
      const urlPath = req.url === '/' ? '/test-page.html' : req.url!;
      const filePath = path.join(FIXTURES_DIR, urlPath);

      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath);
        const types: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
        res.writeHead(200, { 'Content-Type': types[ext] || 'text/plain' });
        res.end(fs.readFileSync(filePath));
      } else {
        // Echo back the full URL so tests can inspect what was requested
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<html><body><pre id="url">${req.url}</pre></body></html>`);
      }
    });

    _server.listen(0, '127.0.0.1', () => {
      const addr = _server!.address() as { port: number };
      _serverPort = addr.port;
      resolve(`http://127.0.0.1:${_serverPort}`);
    });
  });
}

export function stopTestServer() {
  _server?.close();
  _server = null;
}

export function getTestServerBaseUrl(): string {
  return `http://127.0.0.1:${_serverPort}`;
}

// ── Chrome binary ───────────────────────────────────────────────────

function findChromeBinary(): string {
  // Check project-local chrome/ directory first
  const chromeDir = path.join(__dirname, '../../chrome');
  if (fs.existsSync(chromeDir)) {
    const versions = fs.readdirSync(chromeDir).filter(v => !v.startsWith('.'));
    if (versions.length > 0) {
      const latestVersion = versions.sort().reverse()[0]!;
      const chromePath = path.join(chromeDir, latestVersion, 'chrome-linux64', 'chrome');
      if (fs.existsSync(chromePath)) return chromePath;
    }
  }

  // Check Puppeteer cache
  const puppeteerDir = path.join(process.env.HOME || '', '.cache/puppeteer/chrome');
  if (fs.existsSync(puppeteerDir)) {
    const versions = fs.readdirSync(puppeteerDir).filter(v => !v.startsWith('.')).sort().reverse();
    for (const version of versions) {
      const chromePath = path.join(puppeteerDir, version, 'chrome-linux64', 'chrome');
      if (fs.existsSync(chromePath)) return chromePath;
    }
  }

  return '';
}

const CHROME_PATH = findChromeBinary();

// ── Extension launch ────────────────────────────────────────────────

/**
 * Launch a persistent browser context with the Clear Trail extension loaded.
 * Returns the context and the extension ID extracted from the service worker URL.
 */
export async function launchExtension(): Promise<{
  context: BrowserContext;
  extensionId: string;
}> {
  if (!fs.existsSync(path.join(EXTENSION_PATH, 'manifest.json'))) {
    throw new Error(`Extension not found at ${EXTENSION_PATH}. Check manifest.json exists.`);
  }
  if (!fs.existsSync(path.join(EXTENSION_PATH, 'dist', 'service-worker.js'))) {
    throw new Error(`Extension not built. Run 'npm run build' first.`);
  }

  const launchOptions: any = {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-search-engine-choice-screen',
    ],
  };

  if (CHROME_PATH) {
    launchOptions.executablePath = CHROME_PATH;
  }

  const context = await chromium.launchPersistentContext('', launchOptions);

  // Wait for the service worker to register
  let extensionId = '';
  const serviceWorkers = context.serviceWorkers();
  for (const sw of serviceWorkers) {
    const url = sw.url();
    if (url.startsWith('chrome-extension://')) {
      extensionId = url.split('/')[2]!;
      break;
    }
  }

  if (!extensionId) {
    try {
      const sw = await context.waitForEvent('serviceworker', { timeout: 10000 });
      extensionId = sw.url().split('/')[2]!;
    } catch {
      // Service worker not available -- tests that need it will skip
    }
  }

  return { context, extensionId };
}

// ── Service worker helpers ──────────────────────────────────────────

/**
 * Get the extension's service worker from the context.
 */
export function getServiceWorker(context: BrowserContext) {
  const sws = context.serviceWorkers();
  const sw = sws.find(s => s.url().startsWith('chrome-extension://'));
  if (!sw) throw new Error('No extension service worker found');
  return sw;
}

/**
 * Send a message to the extension via the options page as a bridge.
 * Clear Trail has no popup, so we use the options page instead.
 */
export async function sendExtensionMessage(
  context: BrowserContext,
  message: Record<string, any>,
  extensionId: string,
): Promise<any> {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/dist/options/options.html`);
    await page.waitForTimeout(300);

    const result = await page.evaluate(async (msg) => {
      return new Promise((resolve) => {
        chrome.runtime.sendMessage(msg, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        });
        setTimeout(() => resolve({ timeout: true }), 10000);
      });
    }, message);

    return result;
  } finally {
    await page.close();
  }
}
