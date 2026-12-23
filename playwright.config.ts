import { defineConfig, devices } from '@playwright/test'

const PORT = 4173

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
  webServer: {
    // --bypass-lock allows another preview of this project to be open on a different port.
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --bypass-lock`,
    port: PORT,
    reuseExistingServer: false,
  },
})
