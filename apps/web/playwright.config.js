import { defineConfig } from '@playwright/test';

// Tests the real production build. It is built under node_modules/ so that
// dist/ (the folder used for deployment) is never touched by a test run.
const outDir = 'node_modules/.e2e-dist';
const url = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  outputDir: 'node_modules/.e2e-results',
  timeout: 60000,
  expect: { timeout: 10000 },
  reporter: 'list',
  use: {
    baseURL: url,
    browserName: 'chromium',
    serviceWorkers: 'block' // so that every request passes through the network guard
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true } }
  ],
  webServer: {
    command: `npx --no-install vite build --outDir ${outDir} --emptyOutDir && npx --no-install vite preview --outDir ${outDir} --host 127.0.0.1 --port 4173 --strictPort`,
    url,
    timeout: 240000,
    reuseExistingServer: false
  }
});
