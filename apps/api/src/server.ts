import http from 'node:http'
import { createAdapter } from '@socket.io/redis-adapter'
import { Server } from 'socket.io'
import { z } from 'zod'
import { createApp, corsOrigins } from './app'
import { sessionUser, verifyAccess } from './auth'
import { alert, AppError, db, demoMode, env, log, redis } from './core'
import { integrationStatus } from './integrations'
import { startJobs } from './jobs'
import { realtime } from './services/notify'
import { startSimulator } from './services/tracking'

const server = http.createServer(createApp())

const io = new Server(server, { cors: { origin: corsOrigins }, maxHttpBufferSize: 20_000 })
if (redis) io.adapter(createAdapter(redis, redis.duplicate()))
realtime.io = io

io.use(async (socket, next) => {
  try {
    socket.data.user = await verifyAccess(String(socket.handshake.auth.token ?? ''))
    next()
  } catch {
    next(new Error('UNAUTHENTICATED'))
  }
})
io.on('connection', (socket) => {
  const { user } = socket.data
  void socket.join([`user:${user.id}`, `session:${user.sessionId}`])
  if (user.permissions.includes('bookings.read')) void socket.join('ops')
  socket.on('booking:watch', async (bookingId: unknown, ack?: (ok: boolean) => void) => {
    const r = z.uuid().safeParse(bookingId)
    // Only the person who booked, or staff who can see bookings, may follow a collector.
    const ok = r.success && (socket.data.user.permissions.includes('bookings.read') || !!(await db.booking.findFirst({ where: { id: r.data, userId: user.id }, select: { id: true } })))
    if (ok) await socket.join(`booking:${r.data}`)
    if (typeof ack === 'function') ack(ok)
  })
  socket.on('booking:unwatch', (bookingId: unknown) => void socket.leave(`booking:${String(bookingId)}`))
})

// Ending a session disconnects its sockets at once. This catches staff whose role changed while connected.
setInterval(async () => {
  for (const s of io.of('/').sockets.values()) {
    if (!s.rooms.has('ops')) continue
    try {
      s.data.user = await sessionUser(s.data.user.sessionId, s.data.user.id)
      if (!s.data.user.permissions.includes('bookings.read')) for (const r of s.rooms) if (r === 'ops' || r.startsWith('booking:')) void s.leave(r)
    } catch (err) {
      if (err instanceof AppError) s.disconnect(true)
      else log.warn({ err }, 'could not re-check a live connection')
    }
  }
}, 20_000).unref()

const stopJobs = env.RUN_JOBS ? startJobs() : () => {}
const stopSim = env.RUN_JOBS ? startSimulator() : () => {}

server.listen(env.PORT, () => log.info({ port: env.PORT, demoMode, integrations: integrationStatus() }, 'api ready'))

let closing = false
const shutdown = async (signal: string) => {
  if (closing) return
  closing = true
  log.info({ signal }, 'shutting down')
  stopJobs()
  stopSim()
  setTimeout(() => process.exit(1), 10_000).unref()
  await io.close()
  await db.$disconnect()
  redis?.disconnect()
  process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('unhandledRejection', (err) => { log.error({ err }, 'unhandled rejection'); alert('Unhandled rejection', 'server') })
