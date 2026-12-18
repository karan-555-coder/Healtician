import { Router } from 'express'
import { z } from 'zod'
import {
  FREE_CALL_DAYS, activitySchema, ageFrom, bmi, cancelSchema, consultationNotesSchema, consultationSchema, dateKey, dietPlanSchema, goalSchema, istDateKey, istDayStart,
  lifestyleSchema, metricSchema, shareSchema,
} from '@glocal-health/shared'
import { accessibleMemberIds, allow, doctorFor, hasConsent, limiter, memberAccess, type MemberScope } from '../auth'
import { AppError, audit, badRequest, conflict, db, env, log, forbidden, h, id, must, randomToken, readableCode, sha256, signLink, type Prisma, type Tx } from '../core'
import { lock } from '../database'
import { videoJoinUrl, videoOn } from '../integrations'
import { explainReport, type ReportForAi } from '../services/ai'
import { activityFromSteps, refreshScore } from '../services/health'
import { notify, runTx } from '../services/notify'
import { consultationScheduled, queueRefund, startPayment } from '../services/payments'
import { emailReport } from '../services/reports'

const me = (req: Express.Request) => req.user!.id
const day = (key: string) => new Date(`${key}T00:00:00.000Z`)

// ───────────── Reports ─────────────

export const reportRoutes = Router()
const listSelect = {
  id: true, code: true, title: true, isDemo: true, collectedAt: true, publishedAt: true,
  member: { select: { id: true, fullName: true, relation: true } }, laboratory: { select: { name: true } }, parameters: { select: { flag: true } },
} satisfies Prisma.LabReportSelect

reportRoutes.get('/', h(async (req) => {
  const memberId = z.uuid().optional().parse(req.query.memberId || undefined)
  const ids = memberId ? [(await memberAccess(me(req), memberId, 'reports')).id] : await accessibleMemberIds(me(req), 'reports')
  const rows = await db.labReport.findMany({ where: { memberId: { in: ids }, status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, select: listSelect, take: 100 })
  return rows.map(({ parameters, ...r }) => ({ ...r, counts: { total: parameters.length, low: parameters.filter((p) => p.flag === 'LOW').length, high: parameters.filter((p) => p.flag === 'HIGH').length } }))
}))

const myReport = async (userId: string, reportId: string) => {
  const r = must(await db.labReport.findFirst({
    where: { id: reportId, status: 'PUBLISHED' },
    include: { member: true, laboratory: { select: { name: true, city: true, accreditation: true } }, parameters: { orderBy: { sortOrder: 'asc' }, include: { parameter: { select: { code: true, description: true } } } }, booking: { select: { id: true, code: true } } },
  }), 'Report')
  await memberAccess(userId, r.memberId, 'reports')
  return r
}
/** Earlier values of the same parameters for the same person. */
const previousValues = async (r: { id: string; memberId: string; collectedAt: Date; parameters: { parameterId: string }[] }) => {
  const rows = await db.reportParameter.findMany({
    where: { parameterId: { in: r.parameters.map((p) => p.parameterId) }, value: { not: null }, report: { memberId: r.memberId, status: 'PUBLISHED', collectedAt: { lt: r.collectedAt } } },
    select: { parameterId: true, value: true, report: { select: { collectedAt: true } } }, orderBy: { report: { collectedAt: 'desc' } },
  })
  const map = new Map<string, { value: number; date: string }>()
  for (const x of rows) if (!map.has(x.parameterId)) map.set(x.parameterId, { value: x.value!, date: istDateKey(x.report.collectedAt) })
  return map
}

reportRoutes.get('/trends', h(async (req) => {
  const v = z.object({ memberId: z.uuid(), parameterId: z.uuid().optional() }).parse(req.query)
  await memberAccess(me(req), v.memberId, 'reports')
  const rows = await db.reportParameter.findMany({
    where: { value: { not: null }, parameterId: v.parameterId, report: { memberId: v.memberId, status: 'PUBLISHED' } },
    select: { parameterId: true, name: true, group: true, unit: true, value: true, refLow: true, refHigh: true, flag: true, report: { select: { id: true, collectedAt: true, isDemo: true } } },
    orderBy: { report: { collectedAt: 'asc' } },
  })
  const out = new Map<string, { parameterId: string; name: string; group: string; unit: string; refLow: number | null; refHigh: number | null; isDemo: boolean; points: { reportId: string; date: Date; value: number; flag: string }[] }>()
  for (const r of rows) {
    const s = out.get(r.parameterId) ?? { parameterId: r.parameterId, name: r.name, group: r.group, unit: r.unit, refLow: r.refLow, refHigh: r.refHigh, isDemo: false, points: [] }
    Object.assign(s, { refLow: r.refLow, refHigh: r.refHigh, isDemo: s.isDemo || r.report.isDemo })
    s.points.push({ reportId: r.report.id, date: r.report.collectedAt, value: r.value!, flag: r.flag })
    out.set(r.parameterId, s)
  }
  return [...out.values()].sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name))
}))

/** The free call that comes with a booked report, or null when there is none (any more). */
const freeCallFor = async (r: { id: string; bookingId: string | null; publishedAt: Date | null }, client: Tx = db) => {
  if (!r.bookingId || !r.publishedAt) return null
  const until = new Date(r.publishedAt.getTime() + FREE_CALL_DAYS * 86400_000)
  const used = await client.consultation.findFirst({ where: { freeForReportId: r.id, status: { not: 'CANCELLED' } }, select: { id: true } })
  return used || until > new Date() ? { until, consultationId: used?.id ?? null } : null
}

reportRoutes.get('/:id', h(async (req) => {
  const r = await myReport(me(req), id(req))
  const prev = await previousValues(r)
  await audit(req, 'report.viewed', 'lab_report', r.id)
  const { fileKey: _f, aiSummary: _a, enteredById: _e, submittedById: _s, submittedAt: _t, verifiedById: _v, reviewNote: _n, member, parameters, ...rest } = r
  return {
    ...rest,
    freeCall: await freeCallFor(r),
    member: { id: member.id, fullName: member.fullName, relation: member.relation, gender: member.gender, age: ageFrom(member.dateOfBirth, r.collectedAt) },
    parameters: parameters.map(({ parameter, ...p }) => ({ ...p, code: parameter.code, description: parameter.description, previous: prev.get(p.parameterId) ?? null })),
    verifyUrl: `${env.PUBLIC_API_URL}/verify/${r.verificationCode}`,
  }
}))

reportRoutes.post('/:id/explain', limiter('ai', 60 * 60_000, 40, true), h(async (req) => {
  const r = await myReport(me(req), id(req))
  // The report's owner decides about AI, even when a relative opens it.
  const allowAi = await hasConsent(r.member.ownerId, 'AI_ANALYSIS')
  const saved = r.aiSummary as { engine?: string } | null
  if (saved?.engine === 'ai' && allowAi) return saved
  const prev = await previousValues(r)
  const input: ReportForAi = {
    age: ageFrom(r.member.dateOfBirth, r.collectedAt), gender: r.member.gender.toLowerCase(), // Written remarks stay out: they are free text and can hold names.
    parameters: r.parameters.map((p) => ({ code: p.parameter.code, name: p.name, group: p.group, value: p.value, textValue: p.textValue, unit: p.unit, refLow: p.refLow, refHigh: p.refHigh, flag: p.flag, description: p.parameter.description, previous: prev.get(p.parameterId) ?? null })),
  }
  const out = await explainReport(input, allowAi)
  if (out.engine === 'ai') await db.labReport.update({ where: { id: r.id }, data: { aiSummary: out } })
  return { ...out, aiConsent: allowAi }
}))

reportRoutes.get('/:id/pdf-link', h(async (req) => {
  const r = await myReport(me(req), id(req))
  await audit(req, 'report.downloaded', 'lab_report', r.id)
  return { url: `${env.PUBLIC_API_URL}/files/${signLink({ kind: 'report', id: r.id }, 300)}` }
}))
/** Goes only to the confirmed email of the person asking. A typed-in address could send results to a stranger. */
reportRoutes.post('/:id/email', limiter('report-email', 60 * 60_000, 10, true), h(async (req) => {
  const r = await myReport(me(req), id(req))
  const u = await db.user.findUniqueOrThrow({ where: { id: me(req) }, select: { email: true, emailVerifiedAt: true } })
  if (!u.email || !u.emailVerifiedAt) throw badRequest('Add and confirm your email in Account details first', 'EMAIL_UNCONFIRMED')
  const sent = await emailReport(r.id, u.email).catch((err) => {
    log.error({ err }, 'report email failed')
    throw new AppError(503, 'EMAIL_FAILED', 'We could not send the email right now. Please try again shortly.')
  })
  if (!sent) throw new AppError(503, 'EMAIL_OFF', 'Email is not connected on this server yet. You can open the PDF instead.')
  await audit(req, 'report.emailed', 'lab_report', r.id)
  return { sent: true }
}))
const ownReport = async (userId: string, rid: string) => {
  const r = await myReport(userId, rid)
  if (r.member.ownerId !== userId) throw forbidden('Only the account owner can share this report')
  return r
}
reportRoutes.get('/:id/shares', h(async (req) => db.reportShare.findMany({ where: { reportId: (await ownReport(me(req), id(req))).id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, omit: { tokenHash: true } })))
reportRoutes.post('/:id/shares', h(async (req) => {
  const r = await ownReport(me(req), id(req))
  const { hours } = shareSchema.parse(req.body ?? {})
  const token = randomToken(24)
  const s = await db.reportShare.create({ data: { reportId: r.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + hours * 3600_000) } })
  await audit(req, 'report.shared', 'lab_report', r.id, { hours })
  return { id: s.id, url: `${env.PUBLIC_API_URL}/shared/${token}`, expiresAt: s.expiresAt, maxViews: s.maxViews }
}))
reportRoutes.delete('/:id/shares/:shareId', h(async (req) => {
  const r = await ownReport(me(req), id(req))
  await db.reportShare.updateMany({ where: { id: id(req, 'shareId'), reportId: r.id }, data: { revokedAt: new Date() } })
}))

// ───────────── Health tracking ─────────────

export const healthRoutes = Router({ mergeParams: true })
const member = (req: Parameters<typeof id>[0], scope: MemberScope = 'health') => memberAccess(me(req), id(req, 'memberId'), scope)

healthRoutes.get('/summary', h(async (req) => {
  const m = await member(req)
  const since = new Date(Date.now() - 180 * 86400_000)
  const today = day(istDateKey())
  const [metrics, lastWeight, goals, activity, log] = await Promise.all([
    db.healthMetric.findMany({ where: { memberId: m.id, measuredAt: { gte: since } }, orderBy: { measuredAt: 'asc' } }),
    db.healthMetric.findFirst({ where: { memberId: m.id, type: 'WEIGHT' }, orderBy: { measuredAt: 'desc' } }),
    db.healthGoal.findMany({ where: { memberId: m.id } }),
    db.dailyActivity.findUnique({ where: { memberId_date: { memberId: m.id, date: today } } }),
    db.lifestyleLog.findUnique({ where: { memberId_date: { memberId: m.id, date: today } } }),
  ])
  return { member: { id: m.id, fullName: m.fullName, heightCm: m.heightCm }, metrics, bmi: lastWeight && m.heightCm ? bmi(lastWeight.value, m.heightCm) : null, goals, today: { date: istDateKey(), activity, lifestyle: log } }
}))
healthRoutes.post('/metrics', h(async (req) => {
  const m = await member(req)
  const { measuredAt, ...v } = metricSchema.parse(req.body)
  const at = measuredAt ? new Date(measuredAt) : new Date()
  if (at.getTime() > Date.now() + 5 * 60_000) throw badRequest('That time is in the future')
  return db.healthMetric.create({ data: { ...v, memberId: m.id, measuredAt: at } })
}))
healthRoutes.delete('/metrics/:id', h(async (req) => {
  const m = await member(req)
  await db.healthMetric.deleteMany({ where: { id: id(req), memberId: m.id } })
}))
healthRoutes.put('/height', h(async (req) => {
  const m = await member(req)
  await db.familyMember.update({ where: { id: m.id }, data: { heightCm: z.object({ heightCm: z.number().min(30).max(250) }).parse(req.body).heightCm } })
}))
healthRoutes.put('/goals', h(async (req) => {
  const m = await member(req)
  const { type, target, targetDate } = goalSchema.parse(req.body)
  const start = type === 'WEIGHT' ? (await db.healthMetric.findFirst({ where: { memberId: m.id, type: 'WEIGHT' }, orderBy: { measuredAt: 'desc' } }))?.value : null
  const data = { target, targetDate: targetDate ? day(targetDate) : null, startValue: start ?? null }
  return db.healthGoal.upsert({ where: { memberId_type: { memberId: m.id, type } }, create: { memberId: m.id, type, ...data }, update: data })
}))
healthRoutes.delete('/goals/:type', h(async (req) => {
  const m = await member(req)
  await db.healthGoal.deleteMany({ where: { memberId: m.id, type: goalSchema.shape.type.parse(req.params.type) } })
}))
healthRoutes.get('/activity', h(async (req) => {
  const m = await member(req)
  const days = z.coerce.number().int().min(1).max(366).default(30).parse(req.query.days)
  const from = new Date(day(istDateKey()).getTime() - (days - 1) * 86400_000)
  const [rows, goal] = await Promise.all([
    db.dailyActivity.findMany({ where: { memberId: m.id, date: { gte: from } }, orderBy: { date: 'asc' } }),
    db.healthGoal.findUnique({ where: { memberId_type: { memberId: m.id, type: 'STEPS' } } }),
  ])
  return { target: goal?.target ?? 8000, from: from.toISOString().slice(0, 10), days: rows.map((r) => ({ date: r.date.toISOString().slice(0, 10), steps: r.steps, distanceM: r.distanceM, calories: r.calories, source: r.source })) }
}))
const notFuture = (key: string) => { if (key > istDateKey()) throw badRequest('That date is in the future') }
healthRoutes.put('/activity', h(async (req) => {
  const m = await member(req)
  const v = z.array(activitySchema).min(1).max(92).parse(Array.isArray(req.body) ? req.body : [req.body])
  const weight = await db.healthMetric.findFirst({ where: { memberId: m.id, type: 'WEIGHT' }, orderBy: { measuredAt: 'desc' } })
  v.forEach((a) => notFuture(a.date))
  await db.$transaction(async (tx) => {
    for (const a of v) {
      const data = { steps: a.steps, source: a.source, ...activityFromSteps(a.steps, m.heightCm, weight?.value ?? null) }
      await tx.dailyActivity.upsert({ where: { memberId_date: { memberId: m.id, date: day(a.date) } }, create: { memberId: m.id, date: day(a.date), ...data }, update: data })
    }
  })
}))
healthRoutes.put('/lifestyle', h(async (req) => {
  const m = await member(req)
  const { date, ...v } = lifestyleSchema.parse(req.body)
  notFuture(date)
  return db.lifestyleLog.upsert({ where: { memberId_date: { memberId: m.id, date: day(date) } }, create: { memberId: m.id, date: day(date), ...v }, update: { ...v, source: 'MANUAL' } })
}))
healthRoutes.get('/score', h(async (req) => refreshScore((await member(req)).id)))
healthRoutes.get('/diet-plans', h(async (req) => db.dietPlan.findMany({ where: { memberId: (await member(req)).id }, orderBy: { startDate: 'desc' }, include: { doctor: { select: { id: true, name: true, qualification: true } } } })))

// ───────────── Consultations ─────────────

export const consultationRoutes = Router()
const HOLD_MS = 10 * 60_000

/** Free slots come from weekly hours minus appointments already held. */
export const doctorSlots = async (doctorId: string, key: string) => {
  const start = istDayStart(key)
  const weekday = day(key).getUTCDay()
  const [hours, taken] = await Promise.all([
    db.doctorAvailability.findMany({ where: { doctorId, weekday }, orderBy: { startMinute: 'asc' } }),
    db.consultation.findMany({ where: { doctorId, startAt: { gte: start, lt: new Date(start.getTime() + 86400_000) }, OR: [{ status: { in: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW'] } }, { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: new Date() } }] }, select: { startAt: true, endAt: true } }),
  ])
  return hours.flatMap((w) => {
    const out: { startAt: Date; endAt: Date; available: boolean }[] = []
    for (let t = w.startMinute; t + w.slotMinutes <= w.endMinute; t += w.slotMinutes) {
      const startAt = new Date(start.getTime() + t * 60_000), endAt = new Date(startAt.getTime() + w.slotMinutes * 60_000)
      out.push({ startAt, endAt, available: startAt.getTime() > Date.now() + 10 * 60_000 && !taken.some((x) => x.startAt < endAt && x.endAt > startAt) })
    }
    return out
  })
}
consultationRoutes.get('/slots', h((req) => {
  const v = z.object({ doctorId: z.uuid(), date: dateKey }).parse(req.query)
  return doctorSlots(v.doctorId, v.date)
}))

const card = { doctor: { select: { id: true, name: true, kind: true, specialization: true, qualification: true, isDemo: true } }, member: { select: { id: true, fullName: true, relation: true } } }
consultationRoutes.get('/', h((req) => db.consultation.findMany({ where: { userId: me(req) }, orderBy: { startAt: 'desc' }, include: card, omit: { roomName: true }, take: 100 })))

consultationRoutes.post('/', limiter('consult', 60_000, 10, true), h(async (req, res) => {
  const v = consultationSchema.parse(req.body)
  await memberAccess(me(req), v.memberId, 'book')
  if (v.shareReports) await memberAccess(me(req), v.memberId, 'reports')
  const doctor = must(await db.doctor.findFirst({ where: { id: v.doctorId, active: true } }), 'Doctor')
  if (v.followUpOfId) must(await db.consultation.findFirst({ where: { id: v.followUpOfId, userId: me(req), doctorId: doctor.id } }), 'Earlier appointment')
  const startAt = new Date(v.startAt)
  const report = v.freeForReportId ? must(await db.labReport.findFirst({ where: { id: v.freeForReportId, memberId: v.memberId, status: 'PUBLISHED' } }), 'Report') : null
  if (report) await memberAccess(me(req), v.memberId, 'reports')
  const c = await runTx(async (tx, after) => {
    if (report) {
      await lock(tx, `free-call:${report.id}`)
      const free = await freeCallFor(report, tx)
      if (!free || free.consultationId) throw conflict('The free call for this report was already used or has ended', 'FREE_CALL_USED')
    }
    await lock(tx, `doctor:${doctor.id}`)
    const slot = (await doctorSlots(doctor.id, istDateKey(startAt))).find((s) => s.startAt.getTime() === startAt.getTime())
    if (!slot?.available) throw conflict('That time was just taken. Please choose another.', 'SLOT_UNAVAILABLE')
    // Clears a lapsed hold on the same slot, which the unique index would otherwise reject.
    await tx.consultation.updateMany({ where: { doctorId: doctor.id, startAt, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED', cancelReason: 'Payment was not completed in time' } })
    const code = `CN${readableCode(8)}`
    const made = await tx.consultation.create({ data: { code, userId: me(req), memberId: v.memberId, doctorId: doctor.id, startAt, endAt: slot.endAt, reason: v.reason, shareReports: v.shareReports, followUpOfId: v.followUpOfId, ...(report ? { fee: 0, status: 'SCHEDULED' as const, paymentStatus: 'PAID' as const, freeForReportId: report.id } : { fee: doctor.fee, status: 'PENDING_PAYMENT' as const, holdExpiresAt: new Date(Date.now() + HOLD_MS) }), roomName: `c-${code.toLowerCase()}-${randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, '')}` } })
    if (report) await consultationScheduled(tx, after, made.id)
    return made
  })
  res.status(201)
  const { roomName: _r, ...out } = c
  return out
}))
consultationRoutes.get('/:id', h(async (req) => {
  const c = must(await db.consultation.findFirst({ where: { id: id(req), userId: me(req) }, include: { ...card, dietPlan: true, payments: { orderBy: { createdAt: 'desc' }, take: 1 } }, omit: { roomName: true } }), 'Appointment')
  return { ...c, videoAvailable: videoOn() }
}))
consultationRoutes.post('/:id/pay', h((req) => startPayment(me(req), { consultationId: id(req) })))
consultationRoutes.post('/:id/cancel', h(async (req) => {
  const { reason } = cancelSchema.parse(req.body)
  await runTx(async (tx, after) => {
    const c = must(await tx.consultation.findFirst({ where: { id: id(req), userId: me(req) } }), 'Appointment')
    if (c.status === 'SCHEDULED' && c.startAt.getTime() - Date.now() < 2 * 3600_000) throw conflict('Appointments can be cancelled up to 2 hours before they start', 'TOO_LATE')
    await cancelConsultation(tx, after, c.id, reason, me(req))
  })
}))
export const cancelConsultation = async (tx: Parameters<typeof notify>[0], after: Parameters<typeof notify>[1], cid: string, reason: string, actorId: string) => {
  const { count } = await tx.consultation.updateMany({ where: { id: cid, status: { in: ['PENDING_PAYMENT', 'SCHEDULED'] } }, data: { status: 'CANCELLED', cancelReason: reason } })
  if (!count) throw conflict('This appointment can no longer be cancelled')
  const c = await tx.consultation.findUniqueOrThrow({ where: { id: cid }, include: { doctor: true } })
  const paid = await tx.payment.findFirst({ where: { consultationId: cid, status: 'PAID' } })
  if (paid) await queueRefund(tx, paid.id, paid.amount - paid.refundedAmount, reason, actorId)
  await notify(tx, after, c.userId, { type: 'CONSULTATION', title: 'Appointment cancelled', body: `Your appointment with ${c.doctor.name} was cancelled.`, link: `/consultation/${c.id}` })
}
const joinWindow = (c: { startAt: Date; endAt: Date; status: string }) => {
  const from = new Date(c.startAt.getTime() - 10 * 60_000), until = new Date(c.endAt.getTime() + 30 * 60_000)
  if (!['SCHEDULED', 'IN_PROGRESS'].includes(c.status)) throw conflict('This appointment is not open for a call')
  if (Date.now() < from.getTime()) throw conflict('You can join from 10 minutes before the start time', 'TOO_EARLY')
  if (Date.now() > until.getTime()) throw conflict('This appointment has ended', 'ENDED')
  return { from, until }
}
consultationRoutes.post('/:id/join', h(async (req) => {
  const c = must(await db.consultation.findFirst({ where: { id: id(req), userId: me(req) }, include: { member: true } }), 'Appointment')
  return { url: await videoJoinUrl(c.roomName!, { name: c.member.fullName, isDoctor: false, ...joinWindow(c) }) }
}))

// ───────────── Doctor workspace ─────────────

export const doctorRoutes = Router()
doctorRoutes.use(allow('doctor.work'))
doctorRoutes.get('/me', h((req) => doctorFor(req)))
doctorRoutes.get('/consultations', h(async (req) => {
  const d = await doctorFor(req)
  const upcoming = req.query.scope !== 'past'
  const cut = new Date(Date.now() - 2 * 3600_000)
  return db.consultation.findMany({
    where: { doctorId: d.id, ...(upcoming ? { status: { in: ['SCHEDULED', 'IN_PROGRESS'] }, endAt: { gte: cut } } : { OR: [{ status: { in: ['COMPLETED', 'NO_SHOW'] } }, { status: { in: ['SCHEDULED', 'IN_PROGRESS'] }, endAt: { lt: cut } }] }) },
    orderBy: { startAt: upcoming ? 'asc' : 'desc' }, take: 100, include: { member: { select: { fullName: true, gender: true, dateOfBirth: true } } }, omit: { roomName: true },
  })
}))
const myPatient = async (req: Parameters<typeof doctorFor>[0]) => {
  const d = await doctorFor(req)
  return { d, c: must(await db.consultation.findFirst({ where: { id: id(req), doctorId: d.id, status: { notIn: ['PENDING_PAYMENT', 'CANCELLED'] } }, include: { member: true, dietPlan: true } }), 'Appointment') }
}
doctorRoutes.get('/consultations/:id', h(async (req) => {
  const { c } = await myPatient(req)
  await audit(req, 'consultation.viewed', 'consultation', c.id)
  // Reports are visible only when the patient chose to share them for this appointment.
  // It ends a week after the appointment, which leaves time to write notes.
  const open = c.status !== 'NO_SHOW' && Date.now() < c.endAt.getTime() + 7 * 86400_000
  const reports = c.shareReports && open ? await db.labReport.findMany({ where: { memberId: c.memberId, status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, take: 5, select: { id: true, code: true, title: true, isDemo: true, collectedAt: true, remarks: true, parameters: { orderBy: { sortOrder: 'asc' }, select: { name: true, value: true, textValue: true, unit: true, refLow: true, refHigh: true, flag: true } } } }) : []
  const { ownerId: _o, ...m } = c.member
  return { ...c, member: { ...m, age: ageFrom(m.dateOfBirth) }, reports }
}))
doctorRoutes.post('/consultations/:id/join', h(async (req) => {
  const { d, c } = await myPatient(req)
  const url = await videoJoinUrl(c.roomName!, { name: d.name, isDoctor: true, ...joinWindow(c) })
  await db.consultation.updateMany({ where: { id: c.id, status: 'SCHEDULED' }, data: { status: 'IN_PROGRESS' } })
  return { url }
}))
doctorRoutes.post('/consultations/:id/complete', h(async (req) => {
  const { d, c } = await myPatient(req)
  const v = consultationNotesSchema.parse(req.body)
  if (c.startAt > new Date()) throw conflict('This appointment has not started yet')
  await runTx(async (tx, after) => {
    await tx.consultation.update({ where: { id: c.id }, data: { status: 'COMPLETED', doctorNotes: v.doctorNotes, followUpOn: v.followUpOn ? day(v.followUpOn) : null } })
    await notify(tx, after, c.userId, { type: 'CONSULTATION', title: 'Notes from your appointment', body: `${d.name} has added notes${v.followUpOn ? ' and suggested a follow-up' : ''}.`, link: `/consultation/${c.id}` })
  })
  await audit(req, 'consultation.completed', 'consultation', c.id)
}))
doctorRoutes.post('/consultations/:id/no-show', h(async (req) => {
  const { c } = await myPatient(req)
  if (c.startAt > new Date()) throw conflict('This appointment has not started yet')
  await db.consultation.updateMany({ where: { id: c.id, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } }, data: { status: 'NO_SHOW' } })
}))
doctorRoutes.put('/consultations/:id/diet-plan', h(async (req) => {
  const { d, c } = await myPatient(req)
  if (d.kind !== 'DIETITIAN') throw forbidden('Only dietitians can write diet plans')
  const v = dietPlanSchema.parse(req.body)
  const data = { ...v, startDate: day(v.startDate), endDate: day(v.endDate), memberId: c.memberId, doctorId: d.id }
  await runTx(async (tx, after) => {
    await tx.dietPlan.upsert({ where: { consultationId: c.id }, create: { ...data, consultationId: c.id }, update: data })
    await notify(tx, after, c.userId, { type: 'CONSULTATION', title: 'Your diet plan is ready', body: `${d.name} has shared a plan for ${c.member.fullName}.`, link: '/diet-plans' })
  })
}))
