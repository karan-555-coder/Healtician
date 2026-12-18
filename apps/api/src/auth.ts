import type { Request, RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { SignJWT, jwtVerify } from 'jose'
import { BRAND, type PermissionKey, type RoleKey } from '@glocal-health/shared'
import { AppError, badRequest, cache, db, demoMode, env, forbidden, hmac, keys, log, must, notFound, randomDigits, randomToken, redis, safeEqual, sha256, type Tx } from './core'
import { lock } from './database'
import { sendEmail, sendSms } from './integrations'
import { realtime } from './services/notify'
import type { OtpPurpose } from './generated/prisma/enums'

export interface AuthUser { id: string; role: RoleKey; sessionId: string; permissions: string[] }
declare global {
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

const ACCESS_TTL_SEC = 15 * 60
const REFRESH_TTL_MS = 60 * 86400_000

// ───────────── Tokens & sessions ─────────────

const accessToken = (userId: string, role: string, sid: string) =>
  new SignJWT({ role, sid }).setProtectedHeader({ alg: 'HS256' }).setSubject(userId).setIssuer(BRAND.scheme).setIssuedAt().setExpirationTime(`${ACCESS_TTL_SEC}s`).sign(keys.jwt)

export const verifyAccess = async (token: string): Promise<AuthUser> => {
  let sub: string, sid: string
  try {
    const { payload } = await jwtVerify(token, keys.jwt, { issuer: BRAND.scheme, algorithms: ['HS256'] })
    sub = payload.sub!
    sid = payload.sid as string
  } catch {
    throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in again')
  }
  return sessionUser(sid, sub)
}

/** The current rights of a session. Also used to re-check open live connections. */
export const sessionUser = async (sid: string, userId: string): Promise<AuthUser> => {
  // Cached briefly so a suspended user or revoked session loses access within seconds, not minutes.
  const state = await cache.wrap(`auth:${await cache.version('roles')}:${sid}`, 20, async () => {
    const s = await db.session.findUnique({ where: { id: sid }, include: { user: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } })
    if (!s || s.revokedAt || s.expiresAt < new Date() || s.user.status !== 'ACTIVE') return { ok: false as const }
    return { ok: true as const, userId: s.userId, role: s.user.role.key as RoleKey, permissions: s.user.role.permissions.map((p) => p.permission.key) }
  })
  if (!state.ok || state.userId !== userId) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in again')
  return { id: userId, role: state.role, sessionId: sid, permissions: state.permissions }
}

export const createSession = async (req: Request, userId: string) => {
  const user = await db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() }, include: { role: true, profile: true } })
  const refreshToken = randomToken(48)
  const s = await db.session.create({
    data: { userId, tokenHash: sha256(refreshToken), userAgent: req.get('user-agent')?.slice(0, 200), ip: req.ip, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
  })
  return { accessToken: await accessToken(userId, user.role.key, s.id), refreshToken, role: user.role.key as RoleKey, needsProfile: !user.profile }
}

export const rotateSession = async (token: string) => {
  const hash = sha256(token)
  const s = await db.session.findFirst({ where: { OR: [{ tokenHash: hash }, { previousHash: hash }] }, include: { user: { include: { role: true, profile: true } } } })
  const denied = new AppError(401, 'UNAUTHENTICATED', 'Please sign in again')
  if (!s || s.revokedAt || s.expiresAt < new Date() || s.user.status !== 'ACTIVE') throw denied
  if (s.previousHash === hash) {
    // A dropped response can replay the old token; later than that, treat it as stolen.
    if (Date.now() - s.lastUsedAt.getTime() > 30_000) {
      await revokeSessions({ id: s.id })
      log.warn({ sessionId: s.id }, 'refresh token reuse: session revoked')
    }
    throw denied
  }
  const refreshToken = randomToken(48)
  const { count } = await db.session.updateMany({
    where: { id: s.id, tokenHash: hash },
    data: { tokenHash: sha256(refreshToken), previousHash: hash, lastUsedAt: new Date(), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
  })
  if (!count) throw denied
  return { accessToken: await accessToken(s.userId, s.user.role.key, s.id), refreshToken, role: s.user.role.key as RoleKey, needsProfile: !s.user.profile }
}

export const revokeSessions = async (where: { id?: string; userId?: string }) => {
  const rows = await db.session.findMany({ where: { ...where, revokedAt: null }, select: { id: true } })
  await db.session.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { revokedAt: new Date() } })
  const v = await cache.version('roles')
  await Promise.all(rows.map((r) => cache.set(`auth:${v}:${r.id}`, { ok: false }, 20)))
  if (rows.length) realtime.io?.in(rows.map((r) => `session:${r.id}`)).disconnectSockets(true)
}

// ───────────── OTP ─────────────

const OTP_TTL_MS = 5 * 60_000
const otpHash = (identifier: string, purpose: string, code: string) => hmac(keys.otp, `${purpose}:${identifier}:${code}`)

export const issueOtp = async (identifier: string, purpose: OtpPurpose) => {
  const code = randomDigits(6)
  const challenge = await db.$transaction(async (tx) => {
    // One at a time per number, so parallel requests cannot all pass the limits below.
    await lock(tx, `otp:${identifier}`)
    const recent = await tx.otpChallenge.findMany({ where: { identifier, purpose, createdAt: { gt: new Date(Date.now() - 3600_000) } }, orderBy: { createdAt: 'desc' } })
    const wait = recent[0] ? 30 - Math.floor((Date.now() - recent[0].createdAt.getTime()) / 1000) : 0
    if (wait > 0) throw new AppError(429, 'OTP_COOLDOWN', `Wait ${wait} seconds before asking for another code`)
    if (recent.length >= 6) throw new AppError(429, 'OTP_LIMIT', 'Too many codes requested. Try again in an hour.')
    return tx.otpChallenge.create({ data: { identifier, purpose, codeHash: otpHash(identifier, purpose, code), expiresAt: new Date(Date.now() + OTP_TTL_MS) } })
  })
  const body = `${code} is your ${BRAND.name} code. It expires in 5 minutes. Never share it.`
  let delivered: boolean
  try {
    delivered = identifier.includes('@') ? await sendEmail(identifier, `Your ${BRAND.name} code`, body) : await sendSms(identifier, code)
  } catch (err) {
    // The code never left, so it must not count towards the wait or the hourly limit.
    await db.otpChallenge.deleteMany({ where: { id: challenge.id } })
    if (!(err instanceof AppError)) log.error({ err }, 'sending a code failed')
    throw new AppError(503, 'OTP_UNAVAILABLE', 'We could not send a code right now. Please try again shortly.')
  }
  if (!delivered && !demoMode) {
    await db.otpChallenge.deleteMany({ where: { id: challenge.id } })
    throw new AppError(503, 'OTP_UNAVAILABLE', 'We could not send a code right now. Please try again shortly.')
  }
  // Shown on screen only when no SMS/email provider is configured and demo mode is on.
  return { sent: true, expiresInSec: OTP_TTL_MS / 1000, demoCode: delivered ? undefined : code }
}

const checkOtp = async (identifier: string, purpose: OtpPurpose, code: string) => {
  const c = await db.otpChallenge.findFirst({ where: { identifier, purpose, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } })
  if (!c) throw badRequest('That code has expired. Ask for a new one.', 'OTP_EXPIRED')
  // Count the attempt first, conditionally, so parallel guesses cannot exceed the limit.
  const { count } = await db.otpChallenge.updateMany({ where: { id: c.id, attempts: { lt: 5 }, consumedAt: null }, data: { attempts: { increment: 1 } } })
  if (!count) throw badRequest('Too many wrong attempts. Ask for a new code.', 'OTP_LOCKED')
  if (!safeEqual(c.codeHash, otpHash(identifier, purpose, code))) throw badRequest('That code is not right', 'OTP_WRONG')
  return c.id
}
/** Checks every code before using any, so one typo does not burn the other code. */
export const consumeOtps = async (purpose: OtpPurpose, codes: [identifier: string, code: string][]) => {
  const ids: string[] = []
  for (const [identifier, code] of codes) ids.push(await checkOtp(identifier, purpose, code))
  for (const id of ids) {
    const { count } = await db.otpChallenge.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: new Date() } })
    if (!count) throw badRequest('That code was already used', 'OTP_EXPIRED')
  }
}
export const consumeOtp = (identifier: string, purpose: OtpPurpose, code: string) => consumeOtps(purpose, [[identifier, code]])

// ───────────── Middleware ─────────────

export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = req.get('authorization')?.replace(/^Bearer /, '')
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in')
  req.user = await verifyAccess(token)
  next()
}
export const can = (req: Request, p: PermissionKey) => !!req.user?.permissions.includes(p)
export const allow = (...perms: PermissionKey[]): RequestHandler => (req, _res, next) => {
  if (!perms.some((p) => can(req, p))) throw forbidden()
  next()
}

/** Redis-backed when available so limits hold across instances. */
const redisStore = (prefix: string, windowMs: number) =>
  redis
    ? {
        prefix,
        async increment(key: string) {
          const k = `rl:${prefix}:${key}`
          const n = await redis!.incr(k)
          let ttl = await redis!.pttl(k)
          if (ttl < 0) await redis!.pexpire(k, (ttl = windowMs))
          return { totalHits: n, resetTime: new Date(Date.now() + Math.max(ttl, 0)) }
        },
        async decrement(key: string) { await redis!.decr(`rl:${prefix}:${key}`) },
        async resetKey(key: string) { await redis!.del(`rl:${prefix}:${key}`) },
      }
    : undefined
export const limiter = (name: string, windowMs: number, limit: number, byUser = false) =>
  rateLimit({
    windowMs,
    limit: env.NODE_ENV === 'test' ? 100_000 : limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: redisStore(name, windowMs),
    ...(byUser && { keyGenerator: (req: Request) => req.user!.id }),
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again.')),
  })

// ───────────── Family member access ─────────────

export type MemberScope = 'reports' | 'book' | 'health'
const GRANT = { reports: 'canViewReports', book: 'canBook', health: 'canManageHealth' } as const

/** The one gate for every read or write of a person's health data by a customer. */
export const memberAccess = async (userId: string, memberId: string, scope: MemberScope, client: Tx = db) => {
  const m = await client.familyMember.findFirst({
    where: {
      id: memberId, deletedAt: null,
      OR: [{ ownerId: userId }, { grants: { some: { granteeId: userId, acceptedAt: { not: null }, [GRANT[scope]]: true } } }],
    },
  })
  // 404 rather than 403, so ids of other people's profiles are not confirmed.
  return must(m, 'Family member')
}
export const accessibleMemberIds = async (userId: string, scope: MemberScope) =>
  (await db.familyMember.findMany({
    where: { deletedAt: null, OR: [{ ownerId: userId }, { grants: { some: { granteeId: userId, acceptedAt: { not: null }, [GRANT[scope]]: true } } }] },
    select: { id: true },
  })).map((m) => m.id)

export const hasConsent = async (userId: string, purpose: string) =>
  (await db.consent.findFirst({ where: { userId, purpose }, orderBy: { createdAt: 'desc' } }))?.granted ?? false

export const collectorFor = async (req: Request) => {
  const c = await db.sampleCollector.findUnique({ where: { userId: req.user!.id } })
  if (!c?.active) throw notFound('Collector profile')
  return c
}
export const doctorFor = async (req: Request) => must(await db.doctor.findUnique({ where: { userId: req.user!.id } }), 'Doctor profile')
