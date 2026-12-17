import compression from 'compression'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import { authenticate, limiter } from './auth'
import { db, env, errorHandler, h, isProd, log, notFound, redis } from './core'
import { adminRoutes } from './routes/admin'
import { crudRoutes } from './routes/admin-crud'
import { addressRoutes, authRoutes, familyRoutes, meRoutes } from './routes/account'
import { bookingRoutes, collectorRoutes, prescriptionRoutes } from './routes/bookings'
import { catalogRoutes } from './routes/catalog'
import { consultationRoutes, doctorRoutes, healthRoutes, reportRoutes } from './routes/clinical'
import { notificationRoutes, paymentStatusRoutes, readingRoutes, reminderRoutes, subscriptionRoutes, ticketRoutes, wellioRoutes } from './routes/engagement'
import { webRoutes, webhookRoutes } from './routes/payments'
import { webApps } from './web-apps'

export const corsOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)

export const createApp = () => {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY)
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, strictTransportSecurity: isProd }))
  app.use(cors({ origin: corsOrigins, maxAge: 600, exposedHeaders: ['content-disposition'] }))
  // Paths only: query strings and link tokens must not reach the logs.
  app.use(pinoHttp({ logger: log, autoLogging: { ignore: (r) => r.url === '/health' }, serializers: { req: (r) => ({ id: r.id, method: r.method, path: String(r.url).split('?')[0]!.replace(/^\/(pay|files|shared|verify)\/.*/, '/$1/…') }), res: (r) => ({ status: r.statusCode }) } }))

  app.get('/health', h(async () => ({ ok: true })))
  app.get('/ready', h(async () => {
    await db.$runCommandRaw({ ping: 1 })
    if (redis) await redis.ping()
    return { ok: true }
  }))
  app.use('/webhooks', webhookRoutes)
  app.use(compression())
  app.use(express.json({ limit: '300kb' }))
  app.use(webRoutes)

  const api = express.Router()
  api.use(limiter('all', 60_000, 400))
  api.use('/auth', authRoutes)
  api.use('/catalog', catalogRoutes)
  api.use(authenticate)
  api.use('/me', meRoutes)
  api.use('/family', familyRoutes)
  api.use('/addresses', addressRoutes)
  api.use('/bookings', bookingRoutes)
  api.use('/prescriptions', prescriptionRoutes)
  api.use('/reports', reportRoutes)
  api.use('/health/:memberId', healthRoutes)
  api.use('/consultations', consultationRoutes)
  api.use('/notifications', notificationRoutes)
  api.use('/reminders', reminderRoutes)
  api.use('/tickets', ticketRoutes)
  api.use('/reading', readingRoutes)
  api.use('/subscriptions', subscriptionRoutes)
  api.use('/payments', paymentStatusRoutes)
  api.use('/wellio', wellioRoutes)
  api.use('/collector', collectorRoutes)
  api.use('/doctor', doctorRoutes)
  api.use('/admin', adminRoutes)
  api.use('/admin/catalog', crudRoutes)
  app.use('/api/v1', api)
  // After every API address, so a page can never hide one.
  app.use(webApps().router)

  app.use(() => { throw notFound('Page') })
  app.use(errorHandler)
  return app
}
