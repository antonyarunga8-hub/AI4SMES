import { defineConfig } from '@playwright/test';

// The tests use the real build, the real server and a real, temporary database. See e2e/setup.js.
export default defineConfig({
  testDir: './e2e',
  outputDir: 'node_modules/.e2e-results',
  globalSetup: './e2e/setup.js',
  timeout: 180000,
  expect: { timeout: 30000 },
  reporter: 'list',
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:4174', browserName: 'chromium' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true } }
  ]
});
