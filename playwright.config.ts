import { defineConfig, devices } from '@playwright/test'

const env = { PORT: '4310', OWNER_KEY: 'browser-test-owner-key-0123456789', DATA_DIR: 'test-results/data' }

export default defineConfig({
  testDir: 'test/browser',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  webServer: [
    { command: 'node dist/server.js', port: 4310, env, reuseExistingServer: false },
    { command: 'node test/browser/static-host.mjs dist/demo 4311', port: 4311, reuseExistingServer: false },
  ],
  projects: [
    { name: 'computer', use: { viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
})
