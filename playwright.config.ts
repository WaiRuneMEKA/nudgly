import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
const UNCONFIGURED_PORT = 4174

// Never the values from .env.local: tests must not reach a real project.
const TEST_SETTINGS = {
  VITE_SUPABASE_URL: 'https://supabase.test',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  VITE_VAPID_PUBLIC_KEY: `B${'A'.repeat(86)}`,
}
const NO_SETTINGS = Object.fromEntries(Object.keys(TEST_SETTINGS).map((name) => [name, '']))

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  // One at a time: the production build and two browsers are heavy on small machines.
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-US',
    timezoneId: 'Asia/Bangkok',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      // --bypass-lock allows another preview of this project to be open on a different port.
      command: `npm run build && npm run preview -- --port ${PORT} --strictPort --bypass-lock`,
      port: PORT,
      env: TEST_SETTINGS,
      reuseExistingServer: false,
    },
    {
      command: `npm run dev -- --port ${UNCONFIGURED_PORT} --strictPort`,
      port: UNCONFIGURED_PORT,
      env: NO_SETTINGS,
      reuseExistingServer: false,
    },
  ],
})
