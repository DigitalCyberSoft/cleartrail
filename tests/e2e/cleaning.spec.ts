/**
 * URL Cleaning E2E Tests
 *
 * Tests that Layer 1 (DNR) and Layer 2 (service worker) correctly strip
 * tracking parameters from real navigations in the browser.
 *
 * Key distinction:
 * - Layer 1 (DNR) handles exact param names only. Fast, pre-request.
 * - Layer 2 (service worker) handles regex rules, fragments, path rewriting.
 *   Fires on webNavigation.onCommitted, redirects via tabs.update().
 *
 * Run with: xvfb-run --auto-servernum npx playwright test tests/e2e/cleaning.spec.ts
 */

import { test, expect, BrowserContext } from '@playwright/test';
import {
  launchExtension,
  getServiceWorker,
  startTestServer,
  stopTestServer,
} from './fixtures';

let baseUrl: string;

test.describe('Layer 1: DNR Parameter Stripping', () => {
  let context: BrowserContext;

  test.beforeAll(async () => {
    baseUrl = await startTestServer();
    const result = await launchExtension();
    context = result.context;

    // Wait for DNR rules to be installed
    const sw = getServiceWorker(context);
    await sw.evaluate(async () => {
      for (let i = 0; i < 30; i++) {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        if (rules.length > 0) return;
        await new Promise(r => setTimeout(r, 500));
      }
    });
  });

  test.afterAll(async () => {
    await context?.close();
    stopTestServer();
  });

  test('strips DNR-eligible params (exact names like Echobox, srsltid)', async () => {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/echo?srsltid=abc&Echobox=def&article=test`);

    const url = page.url();
    expect(url).not.toContain('srsltid');
    expect(url).not.toContain('Echobox');
    expect(url).toContain('article=test');
    await page.close();
  });

  test('strips msclkid', async () => {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/echo?msclkid=abc&product=widget`);

    expect(page.url()).not.toContain('msclkid');
    expect(page.url()).toContain('product=widget');
    await page.close();
  });

  test('strips ttclid', async () => {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/echo?ttclid=abc&video=123`);

    expect(page.url()).not.toContain('ttclid');
    expect(page.url()).toContain('video=123');
    await page.close();
  });
});

test.describe('Layer 2: Service Worker Cleaning', () => {
  let context: BrowserContext;

  test.beforeAll(async () => {
    baseUrl = await startTestServer();
    const result = await launchExtension();
    context = result.context;

    // Wait for full initialization
    await new Promise(r => setTimeout(r, 5000));
  });

  test.afterAll(async () => {
    await context?.close();
    stopTestServer();
  });

  test('strips regex-matched params via Layer 2 (fbclid, utm_source)', async () => {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/echo?fbclid=IwAR0abc&utm_source=newsletter&article=test`);

    // Layer 2 fires on onCommitted and redirects via tabs.update()
    // Wait for the redirect to complete
    await page.waitForTimeout(2000);

    const url = page.url();
    expect(url).not.toContain('fbclid');
    expect(url).not.toContain('utm_source');
    expect(url).toContain('article=test');
    await page.close();
  });
});
