import fs from 'node:fs'
import path from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'

/**
 * Runs a real PostgreSQL 18 from npm binaries, for machines without Docker.
 * Data lives in .data/postgres. Development only.
 */
const dir = path.resolve(import.meta.dirname, '../../../.data/postgres')
const pg = new EmbeddedPostgres({
  databaseDir: dir, user: 'healthician', password: 'healthician', port: 5433, persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
  onError: (e) => console.error(String(e)),
})

if (!fs.existsSync(path.join(dir, 'PG_VERSION')))
  try {
    await pg.initialise()
  } catch (err) {
    if (process.platform === 'win32' && String(err).includes('0xC0000005'))
      console.error('\nPostgreSQL crashed because the Visual C++ runtime on this computer is too old.\nInstall the current x64 one from https://aka.ms/vc14/vc_redist.x64.exe and run this again.\n')
    throw err
  }
await pg.start()
for (const name of ['healthician', 'healthician_test']) {
  try {
    await pg.createDatabase(name)
  } catch (err) {
    if (!String(err).includes('already exists')) throw err
  }
}
console.log('PostgreSQL is running on localhost:5433. Press Ctrl+C to stop.')
const stop = async () => {
  await pg.stop()
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())
setInterval(() => {}, 60_000)
