import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { startMongo } from '../scripts/local-mongo'
import { TEST_DATABASE_URL } from '../vitest.config'

// Not the blocking version: MongoDB stalls when nobody reads its log output.
const run = promisify(exec)

/** Starts an empty MongoDB on this computer, then builds it with the real setup and seed, once per run. */
export default async () => {
  const server = await startMongo(Number(new URL(TEST_DATABASE_URL).port))
  const env = { ...process.env, DATABASE_URL: TEST_DATABASE_URL, NODE_ENV: 'test', DEMO_MODE: 'true', STORAGE_DIR: './storage/test', DEMO_PASSWORD: 'Demo-Pass-2026!', SEED_DEMO: 'true' }
  try {
    await run('npx tsx prisma/setup.ts', { env })
    await run('npx tsx prisma/seed.ts', { env })
  } catch (err) {
    await server.stop()
    throw err
  }
  return () => server.stop()
}
