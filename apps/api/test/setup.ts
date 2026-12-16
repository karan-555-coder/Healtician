import { execSync } from 'node:child_process'
import pg from 'pg'

/** Rebuilds the test database from the real migrations and seed, once per run. */
export default async () => {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://healthician:healthician@localhost:5433/healthician_test'
  if (!/test/.test(new URL(url).pathname)) throw new Error('TEST_DATABASE_URL must point at a database with "test" in its name')
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await client.end()
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', DEMO_MODE: 'true', STORAGE_DIR: './storage/test', DEMO_PASSWORD: 'Demo-Pass-2026!', SEED_DEMO: 'true' }
  execSync('npx prisma migrate deploy', { env, stdio: 'pipe' })
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'pipe' })
}
