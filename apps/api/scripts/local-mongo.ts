import fs from 'node:fs'
import path from 'node:path'
import { MongoMemoryReplSet } from 'mongodb-memory-server'

const data = path.resolve(import.meta.dirname, '../../../.data')
/** A real MongoDB on this computer. Without `folder` it starts empty and keeps nothing. */
export const startMongo = async (port: number, folder?: string) => {
  const dbPath = folder && path.join(data, folder)
  if (dbPath) fs.mkdirSync(dbPath, { recursive: true })
  return MongoMemoryReplSet.create({
    binary: { downloadDir: path.join(data, 'mongodb-binaries') },
    replSet: { name: 'healthician', count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ port, ...(dbPath && { dbPath }) }],
  }).catch((err) => {
    if (process.platform === 'win32' && /3221225477|0xC0000005/i.test(String(err))) console.error('\nMongoDB crashed because the Visual C++ runtime on this computer is too old.\nInstall the current x64 one from https://aka.ms/vc14/vc_redist.x64.exe and run this again.\n')
    throw err
  })
}
