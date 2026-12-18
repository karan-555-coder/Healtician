import 'dotenv/config'
import crypto from 'node:crypto'
import { promisify } from 'node:util'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { Redis } from 'ioredis'
import { pino } from 'pino'
import { z } from 'zod'
import { openDatabase, type Db, type Tx } from './database'
import { Prisma } from './generated/prisma/client'

// ───────────── Environment ─────────────

const bool = z.enum(['true', 'false', '']).optional().transform((v) => v === 'true')
const opt = z.string().optional().transform((v) => v || undefined)

const parsed = z.object({
  // Built code counts as production unless told otherwise, so a server that forgot this setting is strict, not open.
  NODE_ENV: z.enum(['development', 'test', 'production']).default(import.meta.url.endsWith('.ts') ? 'development' : 'production'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default('mongodb://127.0.0.1:27018/healthician?replicaSet=healthician'),
  DATABASE_POOL: z.coerce.number().default(10),
  REDIS_URL: opt,
  PUBLIC_API_URL: z.string().default('http://localhost:4000'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8081'),
  TRUST_PROXY: z.coerce.number().default(0),
  APP_SECRET: z.string().min(32).default('dev-only-app-secret-change-me-0123456789abcdef'),
  DATA_ENCRYPTION_KEY: z.string().min(32).default('dev-only-data-key-change-me-0123456789abcdef'),
  STORAGE_DIR: z.string().default('./storage'),
  S3_ENDPOINT: opt, S3_BUCKET: opt, S3_REGION: z.string().default('auto'), S3_ACCESS_KEY_ID: opt, S3_SECRET_ACCESS_KEY: opt,
  RAZORPAY_KEY_ID: opt, RAZORPAY_KEY_SECRET: opt, RAZORPAY_WEBHOOK_SECRET: opt,
  MSG91_AUTH_KEY: opt, MSG91_TEMPLATE_ID: opt,
  SMTP_HOST: opt, SMTP_PORT: z.coerce.number().default(587), SMTP_USER: opt, SMTP_PASS: opt,
  RESEND_API_KEY: opt, BREVO_API_KEY: opt, EMAIL_FROM: z.string().default('Glocal Health <no-reply@glocalhealth.example>'),
  EXPO_ACCESS_TOKEN: opt,
  DAILY_API_KEY: opt,
  ANTHROPIC_API_KEY: opt,
  AI_MODEL: z.string().default('claude-opus-5-5'),
  OSRM_URL: opt,
  TAX_RATE_PERCENT: z.coerce.number().min(0).max(28).default(0),
  /** Sandbox payments, on-screen OTPs and simulated tracking. Refused in production unless set on purpose. */
  DEMO_MODE: bool,
  RUN_JOBS: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  LOG_LEVEL: z.string().default('info'),
  ALERT_WEBHOOK_URL: opt,
}).safeParse(process.env)

if (!parsed.success) {
  console.error('Invalid environment:\n' + z.prettifyError(parsed.error))
  process.exit(1)
}
export const env = parsed.data
export const isProd = env.NODE_ENV === 'production'
/** Demo behaviour is on by default outside production and opt-in inside it. */
export const demoMode = isProd ? env.DEMO_MODE : process.env.DEMO_MODE !== 'false'
if (isProd && [env.APP_SECRET, env.DATA_ENCRYPTION_KEY].some((s) => s.startsWith('dev-only'))) {
  console.error('APP_SECRET and DATA_ENCRYPTION_KEY must be set in production')
  process.exit(1)
}

export const log = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.phone', '*.email', '*.code', '*.password', '*.refreshToken', '*.token'],
    censor: '[redacted]',
  },
})

const alerted = new Map<string, number>()
/** Tells the team about a failure, at most once in 5 minutes per kind. Sends no message text, since errors can quote personal data. */
export const alert = (kind: string, where: string) => {
  const key = `${kind}:${where}`
  if (!env.ALERT_WEBHOOK_URL || Date.now() - (alerted.get(key) ?? 0) < 5 * 60_000) return
  if (alerted.size > 500) alerted.clear()
  alerted.set(key, Date.now())
  void fetch(env.ALERT_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `[${env.NODE_ENV}] ${kind} in ${where}. See the API log.` }), signal: AbortSignal.timeout(5000) }).catch((err) => log.warn({ err: String(err) }, 'alert not sent'))
}

// ───────────── Database ─────────────

export const db = openDatabase(env.DATABASE_URL, env.DATABASE_POOL)
export { Prisma, type Tx }

// ───────────── Errors ─────────────

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message)
  }
}
export const badRequest = (m: string, code = 'BAD_REQUEST', details?: unknown) => new AppError(400, code, m, details)
export const forbidden = (m = 'You do not have access to this') => new AppError(403, 'FORBIDDEN', m)
export const notFound = (what = 'Item') => new AppError(404, 'NOT_FOUND', `${what} not found`)
export const conflict = (m: string, code = 'CONFLICT', details?: unknown) => new AppError(409, code, m, details)

export const must = <T>(v: T | null | undefined, what?: string): T => {
  if (v == null) throw notFound(what)
  return v
}

/** MongoDB does not check that a referenced row exists, so ids chosen in a form are checked here. */
export const mustExist = async (client: Tx, model: string, ids: (string | null | undefined)[]) => {
  const want = [...new Set(ids.filter((x): x is string => !!x))]
  if (want.length && (await (client as any)[model].count({ where: { id: { in: want } } })) !== want.length) throw conflict('Something you chose no longer exists. Refresh and try again.', 'STALE')
}

export const errorHandler = (err: any, req: Request, res: Response, _next: NextFunction) => {
  let e: AppError
  if (err instanceof AppError) e = err
  else if (err instanceof z.ZodError)
    e = new AppError(422, 'VALIDATION', err.issues[0]?.message ?? 'Check the form', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })))
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') e = conflict('That already exists', 'DUPLICATE')
  else if (err instanceof Prisma.PrismaClientKnownRequestError && ['P2003', 'P2014'].includes(err.code)) e = conflict('This is used elsewhere, so it cannot be removed. Deactivate it instead.', 'IN_USE')
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') e = notFound()
  else if (err?.type === 'entity.parse.failed') e = badRequest('The request body is not valid JSON')
  else if (err?.code === 'LIMIT_FILE_SIZE') e = new AppError(413, 'FILE_TOO_LARGE', 'Files can be up to 10 MB')
  else {
    // The route pattern, not the address: addresses can hold link tokens.
    const route = `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`
    log.error({ err, route }, 'unhandled error')
    alert(err?.name ?? 'Error', route)
    e = new AppError(500, 'INTERNAL', 'Something went wrong on our side. Please try again.')
  }
  if (res.headersSent) return res.end()
  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } })
}

// ───────────── HTTP helpers ─────────────

/** Wraps a handler: whatever it returns is sent as JSON; `undefined` becomes 204. */
export const h = (fn: (req: Request, res: Response) => unknown): RequestHandler => async (req, res) => {
  const out = await fn(req, res)
  if (res.headersSent) return
  if (out === undefined) res.status(204).end()
  else res.json(out)
}
export const id = (req: Request, name = 'id') => {
  const r = z.uuid().safeParse(req.params[name])
  if (!r.success) throw notFound()
  return r.data
}
export const page = (req: Request, max = 100) =>
  z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(max).default(20) }).parse(req.query)
export const q = (req: Request, name: string) => {
  const v = req.query[name]
  if (typeof v !== 'string' || !v.trim()) return undefined
  return v.trim().slice(0, 100)
}

// ───────────── Cache ─────────────

export const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, enableReadyCheck: true }) : null
redis?.on('error', (err) => log.warn({ err: err.message }, 'redis error'))

const local = new Map<string, { v: string; exp: number }>()
/** Redis when configured, otherwise per-process. Never the source of truth. */
export const cache = {
  async get<T>(key: string): Promise<T | null> {
    if (redis) {
      const v = await redis.get(key).catch(() => null)
      return v ? JSON.parse(v) : null
    }
    const hit = local.get(key)
    if (!hit || hit.exp < Date.now()) return null
    return JSON.parse(hit.v)
  },
  async set(key: string, value: unknown, ttlSec: number) {
    const v = JSON.stringify(value)
    if (redis) await redis.set(key, v, 'EX', ttlSec).catch(() => null)
    else {
      if (local.size > 5000) local.clear()
      local.set(key, { v, exp: Date.now() + ttlSec * 1000 })
    }
  },
  async wrap<T>(key: string, ttlSec: number, load: () => Promise<T>): Promise<T> {
    const hit = await cache.get<T>(key)
    if (hit !== null) return hit
    const fresh = await load()
    await cache.set(key, fresh, ttlSec)
    return fresh
  },
  /** Catalogue entries share one version, so one bump invalidates them all. */
  async version(scope: string) {
    return (await cache.get<number>(`v:${scope}`)) ?? 0
  },
  async bump(scope: string) {
    await cache.set(`v:${scope}`, Date.now(), 86400 * 30)
  },
}

// ───────────── Crypto ─────────────

const derive = (secret: string, label: string) => Buffer.from(crypto.hkdfSync('sha256', secret, 'healthician', label, 32))
export const keys = {
  jwt: derive(env.APP_SECRET, 'jwt'),
  otp: derive(env.APP_SECRET, 'otp'),
  link: derive(env.APP_SECRET, 'link'),
  data: derive(env.DATA_ENCRYPTION_KEY, 'files'),
}
export const sha256 = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex')
export const hmac = (key: Buffer | string, s: string | Buffer) => crypto.createHmac('sha256', key).update(s).digest('hex')
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url')
export const randomDigits = (n: number) => String(crypto.randomInt(0, 10 ** n)).padStart(n, '0')
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const readableCode = (n: number) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')

const scrypt = promisify(crypto.scrypt) as (p: string, s: Buffer, len: number) => Promise<Buffer>
export const hashPassword = async (password: string) => {
  const salt = crypto.randomBytes(16)
  return `${salt.toString('base64')}.${(await scrypt(password, salt, 64)).toString('base64')}`
}
export const checkPassword = async (password: string, stored: string | null | undefined) => {
  // Always does the work, so timing does not reveal which emails exist.
  const [salt, hash] = (stored ?? `${'A'.repeat(22)}==.${'A'.repeat(86)}==`).split('.') as [string, string]
  const ok = safeEqual((await scrypt(password, Buffer.from(salt, 'base64'), 64)).toString('base64'), hash)
  return ok && !!stored
}

/** Short-lived signed token for links opened outside the app (PDF viewer, checkout page). */
export const signLink = (payload: Record<string, string>, ttlSec: number) => {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlSec * 1000 })).toString('base64url')
  return `${body}.${hmac(keys.link, body)}`
}
export const readLink = <T extends Record<string, string>>(token: string, ...kinds: string[]): T => {
  const [body = '', sig = '', ...extra] = token.split('.')
  if (extra.length || !safeEqual(sig, hmac(keys.link, body))) throw new AppError(403, 'BAD_LINK', 'This link is not valid')
  const data = JSON.parse(Buffer.from(body, 'base64url').toString())
  if (data.exp < Date.now() || !kinds.includes(data.kind)) throw new AppError(410, 'LINK_EXPIRED', 'This link has expired. Open it again from the app.')
  return data
}

// ───────────── Audit ─────────────

export const audit = async (
  req: Request | null,
  action: string,
  entity: string,
  entityId?: string | null,
  meta?: Record<string, unknown>,
  client: Tx | Db = db,
) => {
  await client.auditLog.create({
    data: {
      // Nobody is signed in yet while signing in, so the account itself is the actor.
      actorId: req?.user?.id ?? (action === 'auth.login' || action === 'auth.recovered' ? entityId : undefined),
      actorRole: req?.user?.role,
      action, entity, entityId,
      ip: req?.ip,
      meta: meta as Prisma.InputJsonValue | undefined,
    },
  })
}
