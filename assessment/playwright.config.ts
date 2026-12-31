import { defineConfig, devices } from '@playwright/test'

const web = 3110
const api = 3111
const grader = 3112
const smtp = 3125
const base = `http://localhost:${web}/english-assessment`
process.env.TEST_MESSAGES_URL = `http://127.0.0.1:${grader}/messages`
process.env.ASSESSMENT_REVIEW_KEY = 'playwright-local-review-key-not-for-deployment'

// Run "npm run build" first with ASSESSMENT_API_URL=http://127.0.0.1:3111, because Next.js fixes rewrites at build time.
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 120_000,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${web}`, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node tests/support/services.mjs', url: `http://127.0.0.1:${grader}/health`, env: { TEST_GRADER_PORT: String(grader), TEST_SMTP_PORT: String(smtp) } },
    { command: 'node dist-api/api/main.js', url: `http://127.0.0.1:${api}/api/health`, env: {
      ASSESSMENT_API_PORT: String(api), ASSESSMENT_REVIEW_KEY: process.env.ASSESSMENT_REVIEW_KEY, ASSESSMENT_GRADER_URL: `http://127.0.0.1:${grader}`,
      ASSESSMENT_PUBLIC_URL: base, ASSESSMENT_SMTP_HOST: '127.0.0.1', ASSESSMENT_SMTP_PORT: String(smtp), ASSESSMENT_TEACHER_EMAIL: 'teacher@example.test',
    } },
    { command: `npx next start --port ${web}`, url: base + '/' },
  ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
})
