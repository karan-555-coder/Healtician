import { startMongo } from './local-mongo'

/** For working without the online database. Data lives in .data/mongodb. Development only. */
const server = await startMongo(27018, 'mongodb')
console.log('MongoDB is running on localhost:27018. Press Ctrl+C to stop.')
const stop = async () => {
  await server.stop({ doCleanup: false })
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())
setInterval(() => {}, 60_000)
