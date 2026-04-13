/**
 * Extension Loading & Service Worker E2E Tests
 *
 * Tests that Clear Trail loads correctly, the service worker starts,
 * DNR rules are installed, and the options page renders.
 *
 * Run with: xvfb-run --auto-servernum npx playwright test tests/e2e/extension.spec.ts
 */

import { test, expect, BrowserContext } from '@playwright/test';
import {
  launchExtension,
  getServiceWorker,
  sendExtensionMessage,
} from './fixtures';

test.describe('Extension Loading', () => {
  let context: BrowserContext;
  let extensionId: string;

  test.beforeAll(async () => {
    const result = await launchExtension();
    context = result.context;
    extensionId = result.extensionId;
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('extension loads and service worker starts', async () => {
    expect(context).toBeTruthy();
    expect(extensionId).toBeTruthy();
    expect(extensionId.length).toBeGreaterThan(10);

    const sws = context.serviceWorkers();
    const extensionSw = sws.find(s => s.url().startsWith('chrome-extension://'));
    expect(extensionSw).toBeTruthy();
  });

  test('options page loads', async () => {
    test.skip(!extensionId, 'Extension ID not available');

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dist/options/options.html`);
    await expect(page.locator('h1')).toContainText('Clear Trail');
    await page.close();
  });

  test('DNR dynamic rules are installed', async () => {
    const sw = getServiceWorker(context);

    // Wait for rules to be installed (service worker init is async)
    await new Promise(r => setTimeout(r, 3000));

    const ruleCount = await sw.evaluate(async () => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules();
      return rules.length;
    });

    // Should have at least the removeParams rule + some redirect rules
    expect(ruleCount).toBeGreaterThan(0);
  });

  test('DNR removeParams rule contains expected tracking params', async () => {
    const sw = getServiceWorker(context);

    const removeParams = await sw.evaluate(async () => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules();
      for (const rule of rules) {
        const params = (rule.action as any)?.redirect?.transform?.queryTransform?.removeParams;
        if (params) return params as string[];
      }
      return [];
    });

    // Check for exact-name params (regex-based params like fbclid are handled by Layer 2)
    expect(removeParams).toContain('Echobox');
    expect(removeParams).toContain('LSNPUBID');
    expect(removeParams).toContain('srsltid');
    expect(removeParams).toContain('msclkid');
    expect(removeParams).toContain('ttclid');
    expect(removeParams.length).toBeGreaterThan(100);
  });

  test('storage is accessible', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dist/options/options.html`);

    const result = await page.evaluate(async () => {
      return new Promise((resolve) => {
        chrome.storage.local.get(null, (data) => resolve(data));
      });
    });

    expect(result).toBeDefined();
    await page.close();
  });

  test('stats message handler responds', async () => {
    const response = await sendExtensionMessage(context, { action: 'getStats' }, extensionId);
    expect(response).toBeTruthy();
    expect(response.stats).toBeDefined();
    expect(response.caches).toBeDefined();
  });
});
