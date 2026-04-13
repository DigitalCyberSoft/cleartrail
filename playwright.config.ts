import { defineConfig } from '@playwright/test';
import path from 'path';
import fs from 'fs';

const findChromeBinary = (): string => {
  const chromeDir = path.join(__dirname, 'chrome');
  if (fs.existsSync(chromeDir)) {
    const versions = fs.readdirSync(chromeDir).filter(v => !v.startsWith('.'));
    if (versions.length > 0) {
      const latestVersion = versions.sort().reverse()[0]!;
      const chromePath = path.join(chromeDir, latestVersion, 'chrome-linux64', 'chrome');
      if (fs.existsSync(chromePath)) return chromePath;
    }
  }
  return '';
};

export const CHROME_PATH = findChromeBinary();
export const EXTENSION_PATH = __dirname;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: 'html',
  timeout: 30000,

  use: {
    trace: 'on-first-retry',
  },

  projects: [
    {
      name: 'chromium',
      use: {},
    },
  ],
});
