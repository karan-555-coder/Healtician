import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import {
  BOOKING_STATUSES, PERMISSIONS, ROLES, broadcastSchema, cancelSchema, formatMoney, istDateKey, istDayStart, messageSchema, pincodeSchema, prescriptionReviewSchema,
  createBookingSchema, printSentSchema, quoteSchema, receiveSchema, refundSchema, rescheduleSchema, resultsSchema, staffSchema, verifySchema,
} from '@glocal-health/shared'
import { allow, revokeSessions } from '../auth'
import { audit, badRequest, cache, conflict, db, env, forbidden, h, hashPassword, id, must, mustExist, page, q, readableCode, signLink, type Prisma } from '../core'
import { integrationStatus } from '../integrations'
import { COVER_INCLUDE, COVER_ORDER, MAX_CODE_TRIES, assignCollector, cancelBooking, coverage, createBooking, placeOf, quote, receiveSamples, renewVisitCode, rescheduleBooking, transition } from '../services/bookings'
import { enqueue, notify, runTx } from '../services/notify'
import { queueRefund } from '../services/payments'
import { createDrafts, publishReport, reportPdf, returnReport, saveResults, submitReport } from '../services/reports'
import { lastLocation, trackingSnapshot } from '../services/tracking'
import { bookingDetail, shapeBooking } from './bookings'
import { cancelConsultation } from './clinical'

export const adminRoutes = Router()
const me = (req: Express.Request) => req.user!.id
const paged = async <T>(req: Parameters<typeof page>[0], find: (a: { skip: number; take: number }) => Promise<T[]>, count: Promise<number>) => {
  const { page: p, limit } = page(req)
  const [items, total] = await Promise.all([find({ skip: (p - 1) * limit, take: limit }), count])
  return { items, total, page: p }
}

/** Samples are taken but the promised report time has passed. */
const lateReports = (): Prisma.BookingWhereInput => ({ status: { in: ['SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'CHECKED_IN', 'TESTING'] }, reportDueAt: { lt: new Date() } })
const PRINT_DUE: Prisma.BookingWhereInput = { status: 'REPORT_READY', printFee: { gt: 0 }, printSentAt: null }

// ───────────── Dashboard ─────────────

/** Adds up `value` for each day in India. */
const perDay = async (model: 'booking' | 'payment', field: string, from: Date, match: object, value: unknown) => {
  const pipeline = [{ $match: { ...match, [field]: { $gte: { $date: from.toISOString() } } } }, { $group: { _id: { $dateToString: { date: `$${field}`, format: '%Y-%m-%d', timezone: '+05:30' } }, n: { $sum: value } } }]
  const rows = (await (db[model] as typeof db.booking).aggregateRaw({ pipeline: pipeline as Prisma.InputJsonValue[] })) as unknown as { _id: string; n: number }[]
  return new Map(rows.map((r) => [r._id, r.n]))
}
adminRoutes.get('/dashboard', allow('dashboard.view'), h(async (req) => {
  const days = z.coerce.number().int().min(7).max(90).default(30).parse(req.query.days)
  const start = new Date(istDayStart(istDateKey()).getTime() - (days - 1) * 86400_000)
  const prev = new Date(start.getTime() - days * 86400_000)
  const today = istDayStart(istDateKey())
  const paid = { status: { in: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] as ('PAID' | 'PARTIALLY_REFUNDED' | 'REFUNDED')[] } }
  const net = async (gte: Date, lt?: Date) => {
    const r = await db.payment.aggregate({ where: { ...paid, paidAt: { gte, lt } }, _sum: { amount: true, refundedAmount: true } })
    return (r._sum.amount ?? 0) - (r._sum.refundedAmount ?? 0)
  }
  const live = { status: { notIn: ['CANCELLED', 'PENDING_PAYMENT'] as ('CANCELLED' | 'PENDING_PAYMENT')[] } }
  const [revenue, revenuePrev, bookings, bookingsPrev, customers, customersPrev, byStatus, ordersByDay, moneyByDay, top, visitsToday, unassigned, drafts, tickets, scripts, failedJobs, toVerify, late, prints] = await Promise.all([
    net(start), net(prev, start),
    db.booking.count({ where: { ...live, createdAt: { gte: start } } }), db.booking.count({ where: { ...live, createdAt: { gte: prev, lt: start } } }),
    db.user.count({ where: { role: { key: 'CUSTOMER' }, createdAt: { gte: start } } }), db.user.count({ where: { role: { key: 'CUSTOMER' }, createdAt: { gte: prev, lt: start } } }),
    db.booking.groupBy({ by: ['status'], where: { createdAt: { gte: start } }, _count: true }),
    perDay('booking', 'createdAt', start, { status: { $nin: ['CANCELLED', 'PENDING_PAYMENT'] } }, 1),
    perDay('payment', 'paidAt', start, {}, { $subtract: ['$amount', '$refundedAmount'] }),
    db.bookingItem.groupBy({ by: ['name'], where: { cancelledAt: null, booking: { ...live, createdAt: { gte: start } } }, _count: true, _sum: { price: true }, orderBy: { _count: { name: 'desc' } }, take: 6 }),
    db.booking.count({ where: { ...live, scheduledStart: { gte: today, lt: new Date(today.getTime() + 86400_000) } } }),
    db.booking.count({ where: { status: 'CONFIRMED', type: 'HOME_COLLECTION' } }), db.labReport.count({ where: { status: 'DRAFT' } }),
    db.supportTicket.count({ where: { status: 'OPEN' } }), db.prescription.count({ where: { status: 'UPLOADED' } }), db.job.count({ where: { status: 'FAILED' } }),
    db.labReport.count({ where: { status: 'IN_REVIEW' } }), db.booking.count({ where: lateReports() }), db.booking.count({ where: PRINT_DUE }),
  ])
  return {
    days,
    kpis: { revenue: { value: revenue, previous: revenuePrev }, bookings: { value: bookings, previous: bookingsPrev }, customers: { value: customers, previous: customersPrev }, average: { value: bookings ? Math.round(revenue / bookings) : 0, previous: bookingsPrev ? Math.round(revenuePrev / bookingsPrev) : 0 } },
    byStatus: byStatus.map((s) => ({ status: s.status, count: s._count })),
    daily: Array.from({ length: days }, (_, i) => istDateKey(new Date(start.getTime() + i * 86400_000))).map((day) => ({ day, bookings: ordersByDay.get(day) ?? 0, revenue: moneyByDay.get(day) ?? 0 })),
    top: top.map((t) => ({ name: t.name, count: t._count, revenue: t._sum.price ?? 0 })),
    attention: { visitsToday, unassigned, drafts, tickets, prescriptions: scripts, failedJobs, toVerify, late, prints },
    integrations: integrationStatus(),
  }
}))

// ───────────── Customers ─────────────

adminRoutes.get('/customers', allow('customers.read'), h((req) => {
  const text = q(req, 'q')
  const where: Prisma.UserWhereInput = { role: { key: 'CUSTOMER' }, status: (q(req, 'status') as 'ACTIVE') || { not: 'DELETED' }, ...(text && { OR: [{ phone: { contains: text } }, { email: { contains: text, mode: 'insensitive' } }, { profile: { fullName: { contains: text, mode: 'insensitive' } } }] }) }
  return paged(req, (a) => db.user.findMany({ where, ...a, orderBy: { createdAt: 'desc' }, select: { id: true, phone: true, email: true, status: true, createdAt: true, lastLoginAt: true, profile: { select: { fullName: true, city: true } }, _count: { select: { bookings: true, familyMembers: true } } } }), db.user.count({ where }))
}))
adminRoutes.get('/customers/:id', allow('customers.read'), h(async (req) => {
  const u = must(await db.user.findFirst({
    where: { id: id(req), role: { key: 'CUSTOMER' } },
    select: {
      id: true, phone: true, email: true, status: true, createdAt: true, lastLoginAt: true, referralCode: true, profile: true, addresses: { where: { deletedAt: null } },
      // Identity only. Conditions, allergies and metrics stay out of the customer desk.
      familyMembers: { where: { deletedAt: null }, select: { id: true, fullName: true, relation: true, gender: true, dateOfBirth: true } },
      bookings: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, code: true, status: true, scheduledStart: true, total: true } },
      subscriptions: { where: { status: 'ACTIVE' }, include: { plan: { select: { name: true } } } }, tickets: { orderBy: { createdAt: 'desc' }, take: 10 },
    },
  }), 'Customer')
  await audit(req, 'customer.viewed', 'user', u.id)
  return u
}))
adminRoutes.post('/customers/:id/status', allow('customers.manage'), h(async (req) => {
  const { status } = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }).parse(req.body)
  const { count } = await db.user.updateMany({ where: { id: id(req), role: { key: 'CUSTOMER' }, status: { not: 'DELETED' } }, data: { status } })
  if (!count) throw badRequest('Customer not found')
  if (status === 'SUSPENDED') await revokeSessions({ userId: id(req) })
  await audit(req, `customer.${status.toLowerCase()}`, 'user', id(req))
}))

/** Booking by phone: operations orders for a registered customer, who pays at the visit. */
const customer = async (uid: string) => must(await db.user.findFirst({ where: { id: uid, role: { key: 'CUSTOMER' }, status: 'ACTIVE' } }), 'Active customer')
adminRoutes.post('/customers/:id/quote', allow('bookings.manage'), h(async (req) => quote((await customer(id(req))).id, quoteSchema.parse(req.body))))
adminRoutes.post('/customers/:id/bookings', allow('bookings.manage'), h(async (req, res) => {
  const u = await customer(id(req))
  const v = createBookingSchema.parse(req.body)
  if (v.paymentMethod !== 'CASH') throw badRequest('Phone bookings are paid at the visit')
  const b = await createBooking(u.id, v, me(req))
  await audit(req, 'booking.created_by_phone', 'booking', b.id, { total: b.total })
  res.status(201)
  return { id: b.id, code: b.code }
}))

// ───────────── Bookings ─────────────

adminRoutes.get('/bookings', allow('bookings.read'), h((req) => {
  const f = z.object({ status: z.enum(BOOKING_STATUSES).optional(), type: z.enum(['HOME_COLLECTION', 'CENTRE_VISIT']).optional(), date: z.iso.date().optional(), todo: z.enum(['late', 'print']).optional() }).parse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== '')))
  const text = q(req, 'q')
  const from = f.date && istDayStart(f.date)
  const where: Prisma.BookingWhereInput = {
    ...(f.todo === 'late' ? lateReports() : f.todo === 'print' ? PRINT_DUE : { status: f.status }), type: f.type, ...(from && { scheduledStart: { gte: from, lt: new Date(from.getTime() + 86400_000) } }),
    ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { user: { phone: { contains: text } } }, { user: { profile: { fullName: { contains: text, mode: 'insensitive' } } } }] }),
  }
  return paged(req, async (a) => (await db.booking.findMany({
    where, ...a, orderBy: { createdAt: 'desc' },
    select: { id: true, code: true, type: true, status: true, scheduledStart: true, total: true, paymentMethod: true, paymentStatus: true, createdAt: true, laboratory: { select: { name: true, city: true } }, user: { select: { phone: true, profile: { select: { fullName: true } } } }, items: { select: { name: true } }, assignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED', 'COMPLETED'] } }, orderBy: { assignedAt: 'desc' }, take: 1, select: { collector: { select: { user: { select: { profile: { select: { fullName: true } } } } } } } } },
  })).map(({ assignments, user, ...b }) => ({ ...b, customer: user.profile?.fullName ?? user.phone, phone: user.phone, collector: assignments[0]?.collector.user.profile?.fullName ?? null })), db.booking.count({ where }))
}))
adminRoutes.get('/bookings/live', allow('bookings.read'), h(async () => {
  const rows = await db.booking.findMany({
    where: { status: { in: ['COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED'] }, scheduledStart: { lt: new Date(Date.now() + 24 * 3600_000) } }, orderBy: { scheduledStart: 'asc' }, take: 200,
    select: { id: true, code: true, status: true, scheduledStart: true, destLat: true, destLng: true, addressSnapshot: true, user: { select: { profile: { select: { fullName: true } } } }, assignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, take: 1, select: { collector: { select: { id: true, user: { select: { phone: true, profile: { select: { fullName: true } } } } } } } } },
  })
  return Promise.all(rows.map(async ({ assignments, user, ...b }) => ({ ...b, customer: user.profile?.fullName ?? 'Customer', collector: assignments[0] ? { id: assignments[0].collector.id, name: assignments[0].collector.user.profile?.fullName, phone: assignments[0].collector.user.phone } : null, ...(await trackingSnapshot(b)) })))
}))
adminRoutes.get('/bookings/:id', allow('bookings.read'), h(async (req) => {
  const b = must(await db.booking.findUnique({ where: { id: id(req) }, include: { ...bookingDetail, reports: { select: { id: true, code: true, memberId: true, title: true, status: true } }, user: { select: { id: true, phone: true, email: true, profile: { select: { fullName: true } } } }, prescription: { select: { id: true, fileName: true, status: true } } } }), 'Booking')
  const { collectionCode: _c, ...shaped } = shapeBooking(b as never) as ReturnType<typeof shapeBooking>
  return { ...shaped, visitCodeLocked: b.collectionAttempts >= MAX_CODE_TRIES, location: await lastLocation(b.id) }
}))
adminRoutes.get('/bookings/:id/collectors', allow('bookings.manage'), h(async (req) => {
  const b = must(await db.booking.findUnique({ where: { id: id(req) } }), 'Booking')
  const from = istDayStart(istDateKey(b.scheduledStart)), place = await placeOf(b)
  const rows = await db.sampleCollector.findMany({ where: { laboratoryId: b.laboratoryId, active: true, user: { status: 'ACTIVE' } }, include: { ...COVER_INCLUDE, user: { select: { phone: true, profile: { select: { fullName: true } } } }, assignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] }, booking: { scheduledStart: { gte: from, lt: new Date(from.getTime() + 86400_000) } } }, select: { bookingId: true, booking: { select: { scheduledStart: true } } } } } })
  return rows.map((c) => ({ id: c.id, covers: coverage(c, place), areas: [...new Set(c.areas.map((a) => a.area.city))].join(', '), pincodes: c.areas.map((a) => a.pincode), name: c.user.profile?.fullName, phone: c.user.phone, online: c.online, rating: c.rating, jobsThatDay: c.assignments.length, current: c.assignments.some((a) => a.bookingId === b.id), clash: c.assignments.some((a) => a.bookingId !== b.id && a.booking.scheduledStart.getTime() === b.scheduledStart.getTime()) }))
    .sort((x, y) => COVER_ORDER.indexOf(x.covers) - COVER_ORDER.indexOf(y.covers) || x.jobsThatDay - y.jobsThatDay)
}))
adminRoutes.post('/bookings/:id/assign', allow('bookings.manage'), h(async (req) => {
  const { collectorId } = z.object({ collectorId: z.uuid() }).parse(req.body)
  await assignCollector(id(req), collectorId, me(req))
  await audit(req, 'booking.assigned', 'booking', id(req), { collectorId })
}))
adminRoutes.post('/bookings/:id/visit-code', allow('bookings.manage'), h(async (req) => {
  await renewVisitCode(id(req))
  await audit(req, 'booking.visit_code_renewed', 'booking', id(req))
}))
adminRoutes.post('/bookings/:id/cancel', allow('bookings.manage'), h(async (req) => {
  await cancelBooking(id(req), cancelSchema.parse(req.body).reason, { actorId: me(req) })
  await audit(req, 'booking.cancelled', 'booking', id(req))
}))
adminRoutes.post('/bookings/:id/reschedule', allow('bookings.manage'), h(async (req) => {
  await rescheduleBooking(id(req), rescheduleSchema.parse(req.body).slotId, me(req))
  await audit(req, 'booking.rescheduled', 'booking', id(req))
}))

adminRoutes.post('/bookings/:id/print-sent', allow('bookings.manage'), h(async (req) => {
  const { tracking } = printSentSchema.parse(req.body)
  await runTx(async (tx, after) => {
    const { count } = await tx.booking.updateMany({ where: { id: id(req), ...PRINT_DUE }, data: { printSentAt: new Date(), printTracking: tracking } })
    if (!count) throw conflict('There is no printed copy to send for this booking')
    const b = await tx.booking.findUniqueOrThrow({ where: { id: id(req) } })
    await notify(tx, after, b.userId, { type: 'REPORT', title: 'Your printed report is in the post', body: `Tracking number: ${tracking}.`, link: `/booking/${b.id}` })
  })
  await audit(req, 'booking.print_sent', 'booking', id(req), { tracking })
}))

// ───────────── Laboratory floor ─────────────

adminRoutes.post('/bookings/:id/receive', allow('samples.manage'), h(async (req) => {
  const v = receiveSchema.parse(req.body)
  await receiveSamples(id(req), me(req), { ...v, note: v.note || undefined })
  await audit(req, 'sample.received', 'booking', id(req), v)
}))
adminRoutes.post('/samples/:id/reject', allow('samples.manage'), h(async (req) => {
  const { reason } = cancelSchema.parse(req.body)
  await runTx(async (tx, after) => {
    const s = must(await tx.sample.findUnique({ where: { id: id(req) }, include: { booking: true } }), 'Sample')
    if (s.status !== 'RECEIVED') throw conflict('Only a received sample can be rejected')
    await tx.sample.update({ where: { id: s.id }, data: { status: 'PENDING', barcode: null, collectedAt: null, receivedAt: null, rejectionReason: reason } })
    await transition(tx, after, s.bookingId, 'CONFIRMED', { actorId: me(req), note: `Sample rejected: ${reason}`, silent: true })
    await notify(tx, after, s.booking.userId, { type: 'BOOKING', title: 'We need a fresh sample', body: `The lab could not use one sample for ${s.booking.code}. Pick a new time. There is no extra charge.`, link: `/booking/${s.bookingId}` })
  })
  await audit(req, 'sample.rejected', 'sample', id(req), { reason })
}))
adminRoutes.post('/bookings/:id/check-in', allow('samples.manage', 'bookings.manage'), h(async (req) => {
  await runTx(async (tx, after) => {
    await transition(tx, after, id(req), 'CHECKED_IN', { actorId: me(req) })
    const b = await tx.booking.findUniqueOrThrow({ where: { id: id(req) } })
    if (b.paymentMethod === 'CASH' && b.paymentStatus === 'PENDING') {
      await tx.payment.create({ data: { userId: b.userId, bookingId: b.id, provider: 'CASH', amount: b.total, status: 'PAID', paidAt: new Date() } })
      await tx.booking.update({ where: { id: b.id }, data: { paymentStatus: 'PAID' } })
    }
  })
  await audit(req, 'booking.checked_in', 'booking', id(req))
}))
adminRoutes.post('/bookings/:id/start-testing', allow('samples.manage'), h(async (req) => {
  await runTx(async (tx, after) => {
    await transition(tx, after, id(req), 'TESTING', { actorId: me(req) })
    await createDrafts(tx, id(req))
  })
  await audit(req, 'booking.testing_started', 'booking', id(req))
}))

adminRoutes.get('/reports', allow('reports.read'), h((req) => {
  const status = z.enum(['DRAFT', 'IN_REVIEW', 'PUBLISHED']).optional().parse(q(req, 'status'))
  const text = q(req, 'q')
  const where: Prisma.LabReportWhereInput = { status, ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { member: { fullName: { contains: text, mode: 'insensitive' } } }, { booking: { code: { contains: text, mode: 'insensitive' } } }] }) }
  return paged(req, (a) => db.labReport.findMany({ where, ...a, orderBy: { createdAt: 'desc' }, select: { id: true, code: true, title: true, status: true, isDemo: true, collectedAt: true, publishedAt: true, member: { select: { fullName: true } }, laboratory: { select: { name: true } }, booking: { select: { code: true } } } }), db.labReport.count({ where }))
}))
adminRoutes.get('/reports/:id', allow('reports.read'), h(async (req) => {
  const r = must(await db.labReport.findUnique({ where: { id: id(req) }, omit: { aiSummary: true, fileKey: true }, include: { member: { select: { fullName: true, gender: true, dateOfBirth: true } }, laboratory: { select: { name: true } }, booking: { select: { id: true, code: true } }, parameters: { orderBy: { sortOrder: 'asc' } } } }), 'Report')
  await audit(req, 'report.viewed', 'lab_report', r.id)
  return r
}))
adminRoutes.put('/reports/:id/results', allow('reports.manage'), h(async (req) => {
  await saveResults(id(req), me(req), resultsSchema.parse(req.body))
  await audit(req, 'report.results_saved', 'lab_report', id(req))
}))
adminRoutes.post('/reports/:id/submit', allow('reports.manage'), h(async (req) => {
  await submitReport(id(req), me(req))
  await audit(req, 'report.submitted', 'lab_report', id(req))
}))
adminRoutes.post('/reports/:id/return', allow('reports.verify'), h(async (req) => {
  await returnReport(id(req), cancelSchema.parse(req.body).reason)
  await audit(req, 'report.sent_back', 'lab_report', id(req))
}))
adminRoutes.post('/reports/:id/publish', allow('reports.verify'), h(async (req) => {
  const { urgent } = verifySchema.parse(req.body ?? {})
  await publishReport(id(req), me(req), urgent)
  await audit(req, 'report.published', 'lab_report', id(req), { urgent })
}))
adminRoutes.get('/reports/:id/pdf-link', allow('reports.read'), h(async (req) => {
  await reportPdf(id(req))
  await audit(req, 'report.downloaded', 'lab_report', id(req))
  return { url: `${env.PUBLIC_API_URL}/files/${signLink({ kind: 'report', id: id(req) }, 300)}` }
}))

// ───────────── Collectors & slots ─────────────

/** A collector can only cover pincodes that their own laboratory serves. */
const setAreas = async (tx: Prisma.TransactionClient, collectorId: string, pincodes: string[]) => {
  const { laboratoryId } = await tx.sampleCollector.findUniqueOrThrow({ where: { id: collectorId } }), want = [...new Set(pincodes)]
  const ok = new Set((await tx.serviceArea.findMany({ where: { laboratoryId, pincode: { in: want } } })).map((a) => a.pincode)), bad = want.filter((p) => !ok.has(p))
  if (bad.length) throw badRequest(`This laboratory does not serve ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ' and others' : ''}. Add it under Laboratories first.`)
  await tx.collectorArea.deleteMany({ where: { collectorId } })
  await tx.collectorArea.createMany({ data: want.map((pincode) => ({ collectorId, pincode })) })
}
adminRoutes.get('/collectors', allow('collectors.manage', 'bookings.read'), h(async (req) => {
  const text = q(req, 'q'), like = { contains: text, mode: 'insensitive' as const }
  const where: Prisma.SampleCollectorWhereInput = text ? { OR: [{ employeeCode: like }, { user: { phone: { contains: text } } }, { user: { profile: { fullName: like } } }, { areas: { some: { OR: [{ pincode: { startsWith: text } }, { area: { city: like } }] } } }] } : {}
  const out = await paged(req, (a) => db.sampleCollector.findMany({ where, ...a, orderBy: { employeeCode: 'asc' }, include: { ...COVER_INCLUDE, laboratory: { select: { name: true } }, user: { select: { phone: true, email: true, profile: { select: { fullName: true } } } }, _count: { select: { assignments: { where: { status: 'COMPLETED' } } } }, assignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, select: { id: true } } } }), db.sampleCollector.count({ where }))
  const [places, crew] = await Promise.all([
    db.serviceArea.findMany({ where: { laboratory: { active: true } }, select: { pincode: true, laboratoryId: true } }),
    db.sampleCollector.findMany({ where: { active: true, user: { status: 'ACTIVE' } }, select: { laboratoryId: true, areas: { select: { pincode: true } } } }),
  ])
  const byPincode = new Set(crew.flatMap((c) => c.areas.map((x) => x.pincode))), goesAnywhere = new Set(crew.filter((c) => !c.areas.length).map((c) => c.laboratoryId))
  const served = places.length, covered = places.filter((p) => byPincode.has(p.pincode) || goesAnywhere.has(p.laboratoryId)).length
  return { ...out, served, covered, items: out.items.map(({ user, _count, assignments, areas, ...c }) => ({ ...c, pincodes: areas.map((a) => a.pincode).sort(), districts: [...new Set(areas.map((a) => a.area.city))].sort(), name: user.profile?.fullName, phone: user.phone, email: user.email, completed: _count.assignments, open: assignments.length })) }
}))
adminRoutes.patch('/collectors/:id', allow('collectors.manage'), h(async (req) => {
  const v = z.object({ vehicle: z.string().max(60), certification: z.string().max(80), laboratoryId: z.uuid(), active: z.boolean(), pincodes: z.array(pincodeSchema).max(100) }).partial().parse(req.body)
  if ((v.active === false || v.laboratoryId) && (await db.collectorAssignment.count({ where: { collectorId: id(req), status: { in: ['ASSIGNED', 'ACCEPTED'] } } }))) throw conflict('Reassign this collector’s open jobs first')
  const { pincodes, ...data } = v
  await db.$transaction(async (tx) => {
    await mustExist(tx, 'laboratory', [v.laboratoryId])
    await tx.sampleCollector.update({ where: { id: id(req) }, data })
    if (pincodes) await setAreas(tx, id(req), pincodes)
    else if (v.laboratoryId) await tx.collectorArea.deleteMany({ where: { collectorId: id(req), area: { laboratoryId: { not: v.laboratoryId } } } })
  })
  await audit(req, 'collector.updated', 'sample_collector', id(req), v)
}))
adminRoutes.get('/slots', allow('labs.manage', 'bookings.read'), h((req) => {
  const v = z.object({ laboratoryId: z.uuid(), date: z.iso.date() }).parse(req.query)
  const from = istDayStart(v.date)
  return db.collectionSlot.findMany({ where: { laboratoryId: v.laboratoryId, startAt: { gte: from, lt: new Date(from.getTime() + 86400_000) } }, orderBy: { startAt: 'asc' } })
}))
adminRoutes.patch('/slots/:id', allow('labs.manage'), h(async (req) => {
  const v = z.object({ capacity: z.number().int().min(0).max(200), active: z.boolean() }).partial().parse(req.body)
  const s = must(await db.collectionSlot.findUnique({ where: { id: id(req) } }), 'Slot')
  if (v.capacity !== undefined && v.capacity < s.booked) throw conflict(`${s.booked} bookings already use this slot`)
  const out = await db.collectionSlot.update({ where: { id: s.id }, data: v })
  await audit(req, 'slot.updated', 'collection_slot', s.id, v)
  return out
}))
adminRoutes.get('/centres/:id/services', allow('labs.manage'), h((req) => db.centreService.findMany({ where: { laboratoryId: id(req) }, include: { test: { select: { name: true, modality: true } } } })))
adminRoutes.put('/centres/:id/services', allow('labs.manage'), h(async (req) => {
  const rows = z.array(z.object({ testId: z.uuid(), price: z.number().int().min(0) })).max(200).parse(req.body)
  await db.$transaction(async (tx) => {
    await mustExist(tx, 'laboratory', [id(req)])
    await mustExist(tx, 'diagnosticTest', rows.map((r) => r.testId))
    await tx.centreService.deleteMany({ where: { laboratoryId: id(req) } })
    await tx.centreService.createMany({ data: rows.map((r) => ({ ...r, laboratoryId: id(req) })) })
  })
  await audit(req, 'centre.services_updated', 'laboratory', id(req), { count: rows.length })
}))

// ───────────── Appointments ─────────────

adminRoutes.get('/consultations', allow('consultations.read'), h((req) => {
  const status = z.enum(['PENDING_PAYMENT', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional().parse(q(req, 'status'))
  const where: Prisma.ConsultationWhereInput = { status, ...(q(req, 'q') && { OR: [{ code: { contains: q(req, 'q'), mode: 'insensitive' } }, { doctor: { name: { contains: q(req, 'q'), mode: 'insensitive' } } }, { member: { fullName: { contains: q(req, 'q'), mode: 'insensitive' } } }] }) }
  // Reason and notes are clinical, so they are left out here.
  return paged(req, (a) => db.consultation.findMany({ where, ...a, orderBy: { startAt: 'desc' }, select: { id: true, code: true, status: true, startAt: true, fee: true, paymentStatus: true, cancelReason: true, doctor: { select: { name: true, kind: true } }, member: { select: { fullName: true } }, user: { select: { phone: true } } } }), db.consultation.count({ where }))
}))
adminRoutes.post('/consultations/:id/cancel', allow('consultations.manage'), h(async (req) => {
  const { reason } = cancelSchema.parse(req.body)
  await runTx((tx, after) => cancelConsultation(tx, after, id(req), reason, me(req)))
  await audit(req, 'consultation.cancelled', 'consultation', id(req))
}))

// ───────────── Payments ─────────────

adminRoutes.get('/payments', allow('payments.read'), h((req) => {
  const status = z.enum(['PENDING', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED']).optional().parse(q(req, 'status'))
  const text = q(req, 'q')
  const where: Prisma.PaymentWhereInput = { status, ...(text && { OR: [{ providerPaymentId: { contains: text } }, { booking: { code: { contains: text, mode: 'insensitive' } } }, { consultation: { code: { contains: text, mode: 'insensitive' } } }, { user: { phone: { contains: text } } }] }) }
  return paged(req, (a) => db.payment.findMany({ where, ...a, orderBy: { createdAt: 'desc' }, include: { refunds: { orderBy: { createdAt: 'desc' } }, user: { select: { phone: true, profile: { select: { fullName: true } } } }, booking: { select: { id: true, code: true } }, consultation: { select: { code: true } }, subscription: { select: { plan: { select: { name: true } } } } } }), db.payment.count({ where }))
}))
adminRoutes.post('/payments/:id/refund', allow('payments.refund'), h(async (req) => {
  const v = refundSchema.parse(req.body)
  const r = await runTx((tx) => queueRefund(tx, id(req), v.amount, v.reason, me(req)))
  await audit(req, 'payment.refunded', 'payment', id(req), { amount: formatMoney(v.amount), reason: v.reason })
  return r
}))
adminRoutes.post('/refunds/:id/retry', allow('payments.refund'), h(async (req) => {
  const { count } = await db.refund.updateMany({ where: { id: id(req), status: 'FAILED' }, data: { status: 'PENDING' } })
  if (!count) throw conflict('Only a failed refund can be retried')
  await enqueue(db, 'refund', { refundId: id(req) })
  await audit(req, 'refund.retried', 'refund', id(req))
}))

// ───────────── Support, prescriptions, broadcasts ─────────────

adminRoutes.get('/tickets', allow('support.manage'), h((req) => {
  const status = z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']).optional().parse(q(req, 'status'))
  return paged(req, (a) => db.supportTicket.findMany({ where: { status }, ...a, orderBy: { updatedAt: 'desc' }, include: { user: { select: { phone: true, profile: { select: { fullName: true } } } } } }), db.supportTicket.count({ where: { status } }))
}))
adminRoutes.get('/tickets/:id', allow('support.manage'), h(async (req) => must(await db.supportTicket.findUnique({ where: { id: id(req) }, include: { user: { select: { id: true, phone: true, profile: { select: { fullName: true } } } }, messages: { orderBy: { createdAt: 'asc' } } } }), 'Ticket')))
adminRoutes.post('/tickets/:id/messages', allow('support.manage'), h(async (req) => {
  const { message } = messageSchema.parse(req.body)
  await runTx(async (tx, after) => {
    const t = await tx.supportTicket.update({ where: { id: id(req) }, data: { status: 'IN_PROGRESS', messages: { create: { authorId: me(req), fromStaff: true, body: message } } } })
    await notify(tx, after, t.userId, { type: 'SUPPORT', title: 'Support replied', body: message.slice(0, 120), link: `/support/${t.id}` })
  })
}))
adminRoutes.post('/tickets/:id/status', allow('support.manage'), h(async (req) => {
  const { status } = z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']) }).parse(req.body)
  await db.supportTicket.update({ where: { id: id(req) }, data: { status } })
  await audit(req, 'ticket.status', 'support_ticket', id(req), { status })
}))
adminRoutes.get('/prescriptions', allow('support.manage'), h((req) => {
  const status = z.enum(['UPLOADED', 'REVIEWED', 'REJECTED']).optional().parse(q(req, 'status'))
  return paged(req, (a) => db.prescription.findMany({ where: { status }, ...a, orderBy: { createdAt: 'desc' }, omit: { fileKey: true }, include: { user: { select: { phone: true, profile: { select: { fullName: true } } } }, member: { select: { fullName: true } } } }), db.prescription.count({ where: { status } }))
}))
adminRoutes.get('/prescriptions/:id/link', allow('support.manage'), h(async (req) => {
  must(await db.prescription.findUnique({ where: { id: id(req) } }), 'Prescription')
  await audit(req, 'prescription.viewed', 'prescription', id(req))
  return { url: `${env.PUBLIC_API_URL}/files/${signLink({ kind: 'prescription', id: id(req) }, 300)}` }
}))
adminRoutes.post('/prescriptions/:id/review', allow('support.manage'), h(async (req) => {
  const v = prescriptionReviewSchema.parse(req.body)
  await runTx(async (tx, after) => {
    const p = await tx.prescription.update({ where: { id: id(req) }, data: v })
    await notify(tx, after, p.userId, { type: 'PRESCRIPTION', title: v.status === 'REVIEWED' ? 'Prescription reviewed' : 'Please upload your prescription again', body: v.reviewNote.slice(0, 160), link: '/prescriptions' })
  })
  await audit(req, 'prescription.reviewed', 'prescription', id(req), { status: v.status })
}))
adminRoutes.post('/notifications/broadcast', allow('notifications.send'), h(async (req) => {
  const v = broadcastSchema.parse(req.body)
  const broadcastId = crypto.randomUUID()
  await enqueue(db, 'broadcast', { broadcastId, ...v })
  await audit(req, 'notification.broadcast', 'broadcast', broadcastId, v)
  return { queued: true }
}))
adminRoutes.get('/notifications/broadcasts', allow('notifications.send'), h(() => db.auditLog.findMany({ where: { action: 'notification.broadcast' }, orderBy: { createdAt: 'desc' }, take: 30 }).then((r) => r.map((x) => ({ id: x.entityId, at: x.createdAt, ...(x.meta as object) })))))

// ───────────── Staff, roles, audit ─────────────

adminRoutes.get('/audit', allow('audit.read'), h(async (req) => {
  const text = q(req, 'q')
  const where: Prisma.AuditLogWhereInput = text ? { OR: [{ action: { contains: text } }, { entity: { contains: text } }, { entityId: text }] } : {}
  const out = await paged(req, (a) => db.auditLog.findMany({ where, ...a, orderBy: { createdAt: 'desc' } }), db.auditLog.count({ where }))
  const people = await db.user.findMany({ where: { id: { in: out.items.flatMap((i) => i.actorId ?? []) } }, select: { id: true, email: true, profile: { select: { fullName: true } } } })
  return { ...out, items: out.items.map((i) => { const u = people.find((p) => p.id === i.actorId); return { ...i, id: String(i.id), actor: u?.profile?.fullName ?? u?.email ?? (i.actorId ? 'User' : 'System') } }) }
}))
adminRoutes.get('/roles', allow('roles.manage'), h(async () => ({
  permissions: Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description })),
  roles: (await db.role.findMany({ include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } })).map((r) => ({ id: r.id, key: r.key, name: r.name, users: r._count.users, permissions: r.permissions.map((p) => p.permission.key) })),
})))
adminRoutes.put('/roles/:id', allow('roles.manage'), h(async (req) => {
  const { permissions } = z.object({ permissions: z.array(z.enum(Object.keys(PERMISSIONS) as [string, ...string[]])) }).parse(req.body)
  const role = must(await db.role.findUnique({ where: { id: id(req) } }), 'Role')
  // Locked so nobody can lock everyone out, or give every customer staff access.
  if (role.key === 'SUPER_ADMIN' || role.key === 'CUSTOMER') throw forbidden('This role cannot be changed')
  const rows = await db.permission.findMany({ where: { key: { in: permissions } } })
  await db.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } })
    await tx.rolePermission.createMany({ data: rows.map((p) => ({ roleId: role.id, permissionId: p.id })) })
  })
  await cache.bump('roles')
  await audit(req, 'role.updated', 'role', role.id, { role: role.key, permissions })
}))
adminRoutes.get('/staff', allow('roles.manage'), h(async (req) => {
  const text = q(req, 'q'), role = z.enum(ROLES).optional().parse(q(req, 'role'))
  const where: Prisma.UserWhereInput = { role: { key: role && role !== 'CUSTOMER' ? role : { not: 'CUSTOMER' } }, status: { not: 'DELETED' }, ...(text && { OR: [{ phone: { contains: text } }, { email: { contains: text, mode: 'insensitive' } }, { profile: { fullName: { contains: text, mode: 'insensitive' } } }] }) }
  const out = await paged(req, (a) => db.user.findMany({ where, ...a, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, email: true, phone: true, status: true, lastLoginAt: true, role: { select: { key: true } }, profile: { select: { fullName: true } } } }), db.user.count({ where }))
  return { ...out, items: out.items.map((u) => ({ ...u, role: u.role.key, name: u.profile?.fullName })) }
}))
adminRoutes.post('/staff', allow('roles.manage'), h(async (req, res) => {
  const v = staffSchema.parse(req.body)
  const role = await db.role.findUniqueOrThrow({ where: { key: v.role } })
  const passwordHash = await hashPassword(v.password)
  const u = await db.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { email: v.email, phone: v.phone, passwordHash, roleId: role.id, referralCode: readableCode(7), profile: { create: { fullName: v.fullName } } } })
    if (v.role === 'COLLECTOR') {
      await mustExist(tx, 'laboratory', [v.laboratoryId])
      const c = await tx.sampleCollector.create({ data: { userId: user.id, laboratoryId: v.laboratoryId!, vehicle: v.vehicle, employeeCode: `COL-${readableCode(5)}` } })
      if (v.pincodes?.length) await setAreas(tx, c.id, v.pincodes)
    }
    if (v.role === 'DOCTOR') {
      const { count } = await tx.doctor.updateMany({ where: { id: v.doctorId, userId: null }, data: { userId: user.id } })
      if (!count) throw conflict('That doctor profile already has a login')
    }
    return user
  })
  await audit(req, 'staff.created', 'user', u.id, { role: v.role })
  res.status(201)
  return { id: u.id }
}))
adminRoutes.patch('/staff/:id', allow('roles.manage'), h(async (req) => {
  const v = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), password: z.string().min(12).max(200), role: z.enum(['SUPER_ADMIN', 'ADMIN', 'OPS_MANAGER', 'LAB_MANAGER']) }).partial().parse(req.body)
  if (id(req) === me(req) && (v.status || v.role)) throw forbidden('You cannot change your own access')
  const u = must(await db.user.findFirst({ where: { id: id(req), role: { key: { not: 'CUSTOMER' } } }, include: { role: true } }), 'Staff member')
  if (v.role && ['COLLECTOR', 'DOCTOR'].includes(u.role.key)) throw badRequest('Create a separate login to give this person an office role')
  await db.user.update({ where: { id: u.id }, data: { status: v.status, ...(v.password && { passwordHash: await hashPassword(v.password) }), ...(v.role && { role: { connect: { key: v.role } } }) } })
  await revokeSessions({ userId: u.id })
  await audit(req, 'staff.updated', 'user', u.id, { status: v.status, role: v.role, passwordReset: !!v.password })
}))
