import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const installedChrome = [
  process.env.WISHLIST_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((path) => path && existsSync(path));

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 35_000,
  workers: 2,
  globalSetup: './tests/browser-server.js',
  use: {
    browserName: 'chromium',
    launchOptions: installedChrome ? { executablePath: installedChrome } : {},
  },
});
