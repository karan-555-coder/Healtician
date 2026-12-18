import { Router } from 'express'
import { z } from 'zod'
import {
  CONSENTS, CONSENT_VERSION, addressSchema, consentSchema, familyGrantSchema, familyMemberSchema, otpSchema, phoneSchema, profileSchema,
  recoverCompleteSchema, recoverPhoneSchema, recoverStartSchema, recoverVerifySchema, refreshSchema, registerSchema, requestOtpSchema,
  requestEmailOtpSchema, staffLoginSchema, verifyEmailOtpSchema, verifyOtpSchema,
} from '@glocal-health/shared'
import { authenticate, consumeOtp, consumeOtps, createSession, issueOtp, limiter, memberAccess, revokeSessions, rotateSession } from '../auth'
import { AppError, audit, badRequest, checkPassword, conflict, db, h, id, must, notFound, readLink, readableCode, signLink } from '../core'
import { activePlan, labForPincode } from '../services/bookings'
import { enqueue, notify, runTx } from '../services/notify'

// ───────────── Sign in ─────────────

export const authRoutes = Router()
const strict = limiter('auth', 10 * 60_000, 30)

// Customers and collectors sign in with a code sent to their mobile number ({ phone }) or their email address ({ email }).
const byEmail = (body: unknown) => typeof body === 'object' && body !== null && 'email' in body

authRoutes.post('/otp/request', strict, h(async (req) =>
  issueOtp(byEmail(req.body) ? requestEmailOtpSchema.parse(req.body).email : requestOtpSchema.parse(req.body).phone, 'LOGIN')))

authRoutes.post('/otp/verify', strict, h(async (req) => {
  const { code, ...contact } = byEmail(req.body) ? verifyEmailOtpSchema.parse(req.body) : verifyOtpSchema.parse(req.body)
  const email = 'email' in contact ? contact.email : undefined
  await consumeOtp(email ?? (contact as { phone: string }).phone, 'LOGIN', code)
  let user = await db.user.findUnique({ where: contact, include: { role: true } })
  // Office staff and doctors need their password. Said only after the code, so it reveals nothing about a number.
  if (user && !['CUSTOMER', 'COLLECTOR'].includes(user.role.key)) throw new AppError(403, 'USE_STAFF_LOGIN', 'This is a staff account. Sign in with your work email and password.')
  if (user && email && !user.emailVerifiedAt && user.role.key === 'CUSTOMER') {
    // Someone typed this address into their own profile but never confirmed it. The code just proved who really
    // owns it, so the unconfirmed claim is dropped instead of letting the owner into a stranger's account.
    await db.user.update({ where: { id: user.id }, data: { email: null } })
    user = null
  }
  if (user && user.status !== 'ACTIVE') throw new AppError(403, 'SUSPENDED', 'This account is suspended. Please contact support.')
  if (!user) {
    const role = await db.role.findUniqueOrThrow({ where: { key: 'CUSTOMER' } })
    user = await db.user.create({ data: { ...contact, emailVerifiedAt: email && new Date(), roleId: role.id, referralCode: readableCode(7) }, include: { role: true } })
  } else if (email && !user.emailVerifiedAt) {
    // A collector's address was entered by the office; the code confirms it.
    await db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } })
  }
  await audit(req, 'auth.login', 'user', user.id, { method: 'otp' })
  return createSession(req, user.id)
}))

authRoutes.post('/staff/login', limiter('staff', 10 * 60_000, 15), h(async (req) => {
  const { email, password } = staffLoginSchema.parse(req.body)
  const user = await db.user.findUnique({ where: { email }, include: { role: true } })
  const ok = await checkPassword(password, user?.passwordHash)
  if (!ok || !user || user.status !== 'ACTIVE' || user.role.key === 'CUSTOMER') {
    await audit(req, 'auth.login_failed', 'user', user?.id)
    throw new AppError(401, 'BAD_LOGIN', 'The email or password is not right')
  }
  await audit(req, 'auth.login', 'user', user.id, { method: 'password' })
  return createSession(req, user.id)
}))

authRoutes.post('/refresh', limiter('refresh', 60_000, 60), h((req) => rotateSession(refreshSchema.parse(req.body).refreshToken)))
authRoutes.post('/logout', authenticate, h(async (req) => {
  const { pushToken } = z.object({ pushToken: z.string().max(200).optional() }).parse(req.body ?? {})
  if (pushToken) await db.pushToken.deleteMany({ where: { token: pushToken, userId: req.user!.id } })
  await revokeSessions({ id: req.user!.sessionId })
}))

// Recovery: prove the email on file, then prove the new phone.
authRoutes.post('/recover/start', strict, h(async (req) => {
  const { email } = recoverStartSchema.parse(req.body)
  const user = await db.user.findFirst({ where: { email, emailVerifiedAt: { not: null }, status: 'ACTIVE', role: { key: 'CUSTOMER' } } })
  // The reply is the same either way, so this cannot be used to test who has an account.
  if (!user) return { sent: true, expiresInSec: 300 }
  return issueOtp(email, 'RECOVERY')
}))
authRoutes.post('/recover/verify', strict, h(async (req) => {
  const { email, code } = recoverVerifySchema.parse(req.body)
  await consumeOtp(email, 'RECOVERY', code)
  const user = must(await db.user.findFirst({ where: { email, emailVerifiedAt: { not: null } } }), 'Account')
  return { recoveryToken: signLink({ kind: 'recover', userId: user.id }, 10 * 60) }
}))
authRoutes.post('/recover/phone', strict, h(async (req) => {
  const { recoveryToken, phone } = recoverPhoneSchema.parse(req.body)
  readLink(recoveryToken, 'recover')
  if (await db.user.findUnique({ where: { phone } })) throw conflict('That number already has an account. Sign in with it instead.', 'PHONE_IN_USE')
  return issueOtp(phone, 'CHANGE_PHONE')
}))
authRoutes.post('/recover/complete', strict, h(async (req) => {
  const { recoveryToken, phone, code } = recoverCompleteSchema.parse(req.body)
  const { userId } = readLink<{ userId: string }>(recoveryToken, 'recover')
  await consumeOtp(phone, 'CHANGE_PHONE', code)
  await db.user.update({ where: { id: userId }, data: { phone } })
  await revokeSessions({ userId })
  await audit(req, 'auth.recovered', 'user', userId)
  return createSession(req, userId)
}))

// ───────────── Me ─────────────

export const meRoutes = Router()
const asDate = (s: string) => new Date(`${s}T00:00:00.000Z`)

const me = async (userId: string) => {
  const u = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { role: { include: { permissions: { include: { permission: true } } } }, profile: true, consents: { orderBy: { createdAt: 'desc' } }, dataRequests: { where: { status: 'PENDING' } }, familyMembers: { where: { relation: 'SELF' } } },
  })
  const sub = await activePlan(userId)
  return {
    id: u.id, phone: u.phone, email: u.email, emailVerified: !!u.emailVerifiedAt, role: u.role.key, permissions: u.role.permissions.map((p) => p.permission.key), referralCode: u.referralCode, profile: u.profile,
    selfMemberId: u.familyMembers[0]?.id ?? null,
    consents: Object.fromEntries(Object.keys(CONSENTS).map((p) => [p, u.consents.find((c) => c.purpose === p)?.granted ?? false])),
    plan: sub && { name: sub.plan.name, discountPercent: sub.plan.discountPercent, endsAt: sub.endsAt },
    deletion: u.dataRequests.find((d) => d.type === 'DELETE') ?? null,
    unread: await db.notification.count({ where: { userId, readAt: null } }),
  }
}
meRoutes.get('/', h((req) => me(req.user!.id)))

meRoutes.post('/register', h(async (req) => {
  const input = registerSchema.parse(req.body)
  const userId = req.user!.id
  await runTx(async (tx, after) => {
    if (await tx.userProfile.findUnique({ where: { userId } })) throw conflict('Your profile already exists')
    let referredById: string | undefined
    if (input.referralCode) {
      const r = await tx.user.findUnique({ where: { referralCode: input.referralCode } })
      if (!r || r.id === userId) throw badRequest('That referral code is not valid', 'REFERRAL_INVALID')
      referredById = r.id
    }
    const person = { fullName: input.fullName, gender: input.gender, dateOfBirth: asDate(input.dateOfBirth) }
    const current = await tx.user.findUniqueOrThrow({ where: { id: userId } })
    // Someone who signed in by email keeps that address unless they typed a different one, which then needs confirming.
    const email = input.email && input.email !== current.email ? { email: input.email, emailVerifiedAt: null } : {}
    if (email.email && !current.phone) throw badRequest('You sign in with your email, so it cannot be changed here.', 'EMAIL_IS_LOGIN')
    await tx.user.update({ where: { id: userId }, data: { ...email, referredById } })
    await tx.userProfile.create({ data: { userId, ...person } })
    await tx.familyMember.create({ data: { ownerId: userId, relation: 'SELF', ...person } })
    await tx.consent.createMany({ data: Object.entries(input.consents).map(([purpose, granted]) => ({ userId, purpose, granted, version: CONSENT_VERSION })) })
    if (referredById)
      await tx.coupon.create({ data: { code: `WELCOME${readableCode(5)}`, title: 'Welcome gift from your friend', type: 'FLAT', value: 20000, minOrder: 49900, startsAt: new Date(), endsAt: new Date(Date.now() + 30 * 86400_000), usageLimit: 1, userId } })
    await notify(tx, after, userId, { type: 'WELCOME', title: `Welcome, ${input.fullName.split(' ')[0]}`, body: referredById ? 'A ₹200 welcome coupon is waiting in Offers.' : 'Book your first test in under two minutes.', link: referredById ? '/offers' : '/packages' })
  })
  return me(userId)
}))

meRoutes.patch('/', h(async (req) => {
  const { email, dateOfBirth, ...rest } = profileSchema.parse(req.body)
  const userId = req.user!.id
  await db.$transaction(async (tx) => {
    // A new address must be confirmed again before it can recover the account.
    const current = await tx.user.findUniqueOrThrow({ where: { id: userId } })
    if (email !== undefined && email !== current.email) {
      // Without a phone the email is the only way in, and an unconfirmed one could not be used to sign in.
      if (!current.phone) throw badRequest('You sign in with this email. Add a mobile number before changing it.', 'EMAIL_IS_LOGIN')
      await tx.user.update({ where: { id: userId }, data: { email, emailVerifiedAt: null } })
    }
    await tx.userProfile.update({ where: { userId }, data: { ...rest, ...(dateOfBirth && { dateOfBirth: asDate(dateOfBirth) }) } })
    // The SELF member mirrors the profile, because reports are issued to it.
    await tx.familyMember.updateMany({ where: { ownerId: userId, relation: 'SELF' }, data: { fullName: rest.fullName, gender: rest.gender, ...(dateOfBirth && { dateOfBirth: asDate(dateOfBirth) }) } })
  })
  return me(userId)
}))
meRoutes.post('/location', h(async (req) => {
  const v = z.object({ city: z.string().max(80), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).parse(req.body)
  await db.userProfile.update({ where: { userId: req.user!.id }, data: v })
}))

// Both changes decide who can get into the account, so they need a code from the
// current phone as well as from the new number or address. A stolen session is not enough.
const contactLimit = limiter('contact', 3600_000, 10, true)
/** The phone on file, or for someone who joined by email, that confirmed address. */
const currentPhone = async (userId: string) => {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId } })
  return must(u.phone ?? (u.emailVerifiedAt ? u.email : null), 'Current number')
}
const issueBoth = async (userId: string, target: string) => {
  const current = await issueOtp(await currentPhone(userId), 'CHANGE_PHONE')
  return { ...(await issueOtp(target, 'CHANGE_PHONE')), currentDemoCode: current.demoCode }
}
meRoutes.post('/phone/request', contactLimit, h(async (req) => {
  const { phone } = requestOtpSchema.parse(req.body)
  if (await db.user.findUnique({ where: { phone } })) throw conflict('That number already has an account', 'PHONE_IN_USE')
  return issueBoth(req.user!.id, phone)
}))
meRoutes.post('/phone/confirm', contactLimit, h(async (req) => {
  const { phone, code, currentCode } = z.object({ phone: phoneSchema, code: otpSchema, currentCode: otpSchema }).parse(req.body)
  await consumeOtps('CHANGE_PHONE', [[await currentPhone(req.user!.id), currentCode], [phone, code]])
  await db.user.update({ where: { id: req.user!.id }, data: { phone } })
  await audit(req, 'account.phone_changed', 'user', req.user!.id)
  return me(req.user!.id)
}))

const emailToConfirm = async (userId: string) => must((await db.user.findUniqueOrThrow({ where: { id: userId } })).email, 'Email')
meRoutes.post('/email/request', contactLimit, h(async (req) => issueBoth(req.user!.id, await emailToConfirm(req.user!.id))))
meRoutes.post('/email/confirm', contactLimit, h(async (req) => {
  const { code, currentCode } = z.object({ code: otpSchema, currentCode: otpSchema }).parse(req.body)
  const email = await emailToConfirm(req.user!.id)
  await consumeOtps('CHANGE_PHONE', [[await currentPhone(req.user!.id), currentCode], [email, code]])
  await db.user.updateMany({ where: { id: req.user!.id, email }, data: { emailVerifiedAt: new Date() } })
  await audit(req, 'account.email_confirmed', 'user', req.user!.id)
  return me(req.user!.id)
}))

meRoutes.post('/consents', h(async (req) => {
  const { purpose, granted } = consentSchema.parse(req.body)
  if (CONSENTS[purpose].required && !granted) throw badRequest('The app cannot work without this consent. You can delete your account instead.', 'CONSENT_REQUIRED')
  await db.consent.create({ data: { userId: req.user!.id, purpose, granted, version: CONSENT_VERSION } })
  if (purpose === 'AI_ANALYSIS' && !granted) // Withdrawing also drops explanations already stored.
    await db.labReport.updateMany({ where: { member: { ownerId: req.user!.id } }, data: { aiSummary: {} } })
  await audit(req, 'consent.changed', 'user', req.user!.id, { purpose, granted })
  return me(req.user!.id)
}))

meRoutes.get('/sessions', h(async (req) =>
  (await db.session.findMany({ where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastUsedAt: 'desc' }, select: { id: true, userAgent: true, lastUsedAt: true, createdAt: true } }))
    .map((s) => ({ ...s, current: s.id === req.user!.sessionId }))))
meRoutes.delete('/sessions/:id', h((req) => revokeSessions({ id: id(req), userId: req.user!.id })))

meRoutes.post('/push-token', h(async (req) => {
  const v = z.object({ token: z.string().min(10).max(200), platform: z.enum(['ios', 'android', 'web']) }).parse(req.body)
  await db.pushToken.upsert({ where: { token: v.token }, create: { ...v, userId: req.user!.id }, update: { userId: req.user!.id } })
}))

meRoutes.get('/export', limiter('export', 3600_000, 5, true), h(async (req, res) => {
  const userId = req.user!.id
  const data = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      phone: true, email: true, createdAt: true, profile: true, consents: true, addresses: true, notifications: true, reminders: true, subscriptions: true,
      familyMembers: { include: { reports: { where: { status: 'PUBLISHED' }, include: { parameters: true } }, metrics: true, goals: true, activities: true, lifestyleLogs: true, scores: true, dietPlans: true } },
      bookings: { include: { items: true, history: true } }, consultations: true, payments: true, conversations: { include: { messages: true } }, tickets: { include: { messages: true } },
    },
  })
  await db.dataRequest.create({ data: { userId, type: 'EXPORT', status: 'COMPLETED', scheduledFor: new Date(), completedAt: new Date() } })
  await audit(req, 'account.exported', 'user', userId)
  res.setHeader('content-disposition', 'attachment; filename="my-data.json"')
  return data
}))

const GRACE_DAYS = 7
meRoutes.post('/deletion', h(async (req) => {
  const userId = req.user!.id
  if (await db.booking.count({ where: { userId, status: { notIn: ['REPORT_READY', 'CANCELLED'] } } })) throw conflict('You have an active booking. Cancel it or wait for the report first.', 'ACTIVE_BOOKING')
  if (await db.dataRequest.count({ where: { userId, type: 'DELETE', status: 'PENDING' } })) throw conflict('Deletion is already scheduled')
  const scheduledFor = new Date(Date.now() + GRACE_DAYS * 86400_000)
  await runTx(async (tx) => {
    const r = await tx.dataRequest.create({ data: { userId, type: 'DELETE', scheduledFor } })
    await enqueue(tx, 'delete-account', { requestId: r.id }, { runAt: new Date(scheduledFor.getTime() + 1000) })
  })
  await audit(req, 'account.deletion_requested', 'user', userId)
  return me(userId)
}))
meRoutes.delete('/deletion', h(async (req) => {
  await db.dataRequest.updateMany({ where: { userId: req.user!.id, type: 'DELETE', status: 'PENDING' }, data: { status: 'CANCELLED' } })
  return me(req.user!.id)
}))

// ───────────── Family ─────────────

export const familyRoutes = Router()
familyRoutes.get('/', h(async (req) => {
  const userId = req.user!.id
  const [own, shared, invites] = await Promise.all([
    db.familyMember.findMany({ where: { ownerId: userId, deletedAt: null }, orderBy: { createdAt: 'asc' }, include: { grants: { include: { grantee: { select: { phone: true, profile: { select: { fullName: true } } } } } } } }),
    db.familyAccessGrant.findMany({ where: { granteeId: userId, acceptedAt: { not: null }, member: { deletedAt: null } }, include: { member: { include: { owner: { select: { profile: { select: { fullName: true } } } } } } } }),
    db.familyAccessGrant.findMany({ where: { granteeId: userId, acceptedAt: null, member: { deletedAt: null } }, include: { member: { select: { fullName: true, owner: { select: { profile: { select: { fullName: true } } } } } } } }),
  ])
  const full = { canViewReports: true, canBook: true, canManageHealth: true }
  return {
    members: [
      ...own.map(({ grants, ...m }) => ({
        ...m, isOwner: true, sharedBy: null as string | null, access: full,
        grants: grants.map((g) => ({ id: g.id, name: g.grantee.profile?.fullName ?? 'User', phone: g.grantee.phone?.replace(/^\d{6}/, '••••••'), accepted: !!g.acceptedAt, canViewReports: g.canViewReports, canBook: g.canBook, canManageHealth: g.canManageHealth })),
      })),
      ...shared.map((g) => {
        const { owner, ...m } = g.member
        return { ...m, isOwner: false, sharedBy: owner.profile?.fullName ?? null, access: { canViewReports: g.canViewReports, canBook: g.canBook, canManageHealth: g.canManageHealth }, grants: [] }
      }),
    ],
    invites: invites.map((g) => ({ id: g.id, memberName: g.member.fullName, from: g.member.owner.profile?.fullName ?? 'Someone', canViewReports: g.canViewReports, canBook: g.canBook, canManageHealth: g.canManageHealth })),
  }
}))
familyRoutes.post('/', h(async (req) => {
  const v = familyMemberSchema.parse(req.body)
  if ((await db.familyMember.count({ where: { ownerId: req.user!.id, deletedAt: null } })) >= 10) throw badRequest('You can add up to 10 people')
  return db.familyMember.create({ data: { ...v, dateOfBirth: asDate(v.dateOfBirth), ownerId: req.user!.id } })
}))
const owned = async (userId: string, memberId: string) => must(await db.familyMember.findFirst({ where: { id: memberId, ownerId: userId, deletedAt: null } }), 'Family member')

familyRoutes.patch('/:id', h(async (req) => {
  const m = await owned(req.user!.id, id(req))
  const { relation, dateOfBirth, ...v } = familyMemberSchema.partial().parse(req.body)
  // Defaults must not wipe lists the caller did not send.
  for (const k of ['conditions', 'allergies'] as const) if (!(k in req.body)) delete v[k]
  if (m.relation === 'SELF') { delete v.fullName; delete v.gender }
  return db.familyMember.update({ where: { id: m.id }, data: { ...v, ...(m.relation !== 'SELF' && { relation, ...(dateOfBirth && { dateOfBirth: asDate(dateOfBirth) }) }) } })
}))
familyRoutes.delete('/:id', h(async (req) => {
  const m = await owned(req.user!.id, id(req))
  if (m.relation === 'SELF') throw badRequest('You cannot remove yourself')
  if (await db.bookingItem.count({ where: { memberId: m.id, booking: { status: { notIn: ['REPORT_READY', 'CANCELLED'] } } } })) throw conflict(`${m.fullName} has an active booking`)
  await db.$transaction(async (tx) => {
    await tx.familyMember.update({ where: { id: m.id }, data: { deletedAt: new Date() } })
    await tx.familyAccessGrant.deleteMany({ where: { memberId: m.id } })
    await tx.reportShare.updateMany({ where: { report: { memberId: m.id }, revokedAt: null }, data: { revokedAt: new Date() } })
    await tx.chatbotConversation.deleteMany({ where: { memberId: m.id } })
  })
  await audit(req, 'family.removed', 'family_member', m.id)
}))

familyRoutes.post('/:id/grants', limiter('grants', 3600_000, 20, true), h(async (req) => {
  const m = await owned(req.user!.id, id(req))
  const { phone, ...perms } = familyGrantSchema.parse(req.body)
  const grantee = await db.user.findFirst({ where: { phone, status: 'ACTIVE', role: { key: 'CUSTOMER' } } })
  if (!grantee) throw badRequest('Ask them to create an account with this number first', 'NO_ACCOUNT')
  if (grantee.id === req.user!.id) throw badRequest('That is your own number')
  await runTx(async (tx, after) => {
    const key = { memberId: m.id, granteeId: grantee.id }
    const had = await tx.familyAccessGrant.findUnique({ where: { memberId_granteeId: key } })
    // More access than they agreed to needs their agreement again.
    const more = (Object.keys(perms) as (keyof typeof perms)[]).some((k) => perms[k] && !had?.[k])
    await tx.familyAccessGrant.upsert({ where: { memberId_granteeId: key }, create: { ...key, ...perms }, update: { ...perms, ...(more && { acceptedAt: null }) } })
    if (!perms.canViewReports) await tx.chatbotConversation.deleteMany({ where: { memberId: m.id, userId: grantee.id } })
    if (more) await notify(tx, after, grantee.id, { type: 'FAMILY', title: 'Family access shared with you', body: `You can help manage ${m.fullName}'s health. Accept it under Family.`, link: '/family' })
  })
  await audit(req, 'family.shared', 'family_member', m.id, { granteeId: grantee.id, ...perms })
}))
familyRoutes.delete('/grants/:id', h(async (req) => {
  const g = must(await db.familyAccessGrant.findFirst({ where: { id: id(req), OR: [{ granteeId: req.user!.id }, { member: { ownerId: req.user!.id } }] } }), 'Access')
  // Their chats about this person can quote report values, so those go too.
  await db.$transaction(async (tx) => {
    await tx.familyAccessGrant.deleteMany({ where: { id: g.id } })
    await tx.chatbotConversation.deleteMany({ where: { memberId: g.memberId, userId: g.granteeId } })
  })
  await audit(req, 'family.unshared', 'family_access_grant', id(req))
}))
familyRoutes.post('/grants/:id/accept', h(async (req) => {
  const { count } = await db.familyAccessGrant.updateMany({ where: { id: id(req), granteeId: req.user!.id, acceptedAt: null }, data: { acceptedAt: new Date() } })
  if (!count) throw notFound('Invitation')
}))
familyRoutes.get('/:id/bookings', h(async (req) => {
  const m = await memberAccess(req.user!.id, id(req), 'book')
  return db.booking.findMany({ where: { userId: req.user!.id, items: { some: { memberId: m.id } } }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, code: true, status: true, type: true, scheduledStart: true, total: true, items: { where: { memberId: m.id }, select: { name: true } } } })
}))

// ───────────── Addresses ─────────────

export const addressRoutes = Router()
addressRoutes.get('/', h((req) => db.address.findMany({ where: { userId: req.user!.id, deletedAt: null }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] })))
const saveAddress = async (userId: string, body: unknown, existing?: string) => {
  const v = addressSchema.parse(body)
  return db.$transaction(async (tx) => {
    const first = !(await tx.address.count({ where: { userId, deletedAt: null } }))
    const isDefault = v.isDefault || first
    if (isDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } })
    const a = existing ? await tx.address.update({ where: { id: existing }, data: { ...v, isDefault } }) : await tx.address.create({ data: { ...v, isDefault, userId } })
    return { ...a, serviceable: !!(await labForPincode(a.pincode)) }
  })
}
addressRoutes.post('/', h((req) => saveAddress(req.user!.id, req.body)))
const myAddress = async (userId: string, aid: string) => must(await db.address.findFirst({ where: { id: aid, userId, deletedAt: null } }), 'Address')
addressRoutes.put('/:id', h(async (req) => saveAddress(req.user!.id, req.body, (await myAddress(req.user!.id, id(req))).id)))
addressRoutes.delete('/:id', h(async (req) => {
  await db.address.update({ where: { id: (await myAddress(req.user!.id, id(req))).id }, data: { deletedAt: new Date(), isDefault: false } })
}))
