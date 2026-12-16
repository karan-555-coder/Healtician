import { defineConfig } from 'vitest/config'

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://healthician:healthician@localhost:5433/healthician_test'

export default defineConfig({
  test: {
    globalSetup: './test/setup.ts',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Third-party keys are blanked so a developer's .env can never reach a live service.
    env: { NODE_ENV: 'test', DATABASE_URL, STORAGE_DIR: './storage/test', DEMO_MODE: 'true', REDIS_URL: '', ANTHROPIC_API_KEY: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', MSG91_AUTH_KEY: '', RESEND_API_KEY: '', DAILY_API_KEY: '', OSRM_URL: '' },
  },
})
