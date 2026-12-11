import { defineConfig, devices } from '@playwright/test'

const external = process.env.ASSESSMENT_TEST_URL

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 45_000,
  use: { baseURL: external || 'http://127.0.0.1:3110' },
  webServer: external ? undefined : [
    { command: 'python grader/server.py', url: 'http://127.0.0.1:3102/health', env: { ASSESSMENT_OLLAMA_MODEL: '', ASSESSMENT_WHISPER_MODEL: '' } },
    { command: 'npm run dev:api', url: 'http://127.0.0.1:3101/api/health', env: { ASSESSMENT_REVIEW_KEY: process.env.ASSESSMENT_REVIEW_KEY || 'playwright-local-review-key-not-for-deployment' } },
    { command: 'npx next start --port 3110', url: 'http://127.0.0.1:3110/english-assessment/' },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'msedge' } },
  ],
})
