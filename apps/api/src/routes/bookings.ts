import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { ACTIVE_STATUSES, cancelMemberSchema, cancelSchema, collectSchema, createBookingSchema, istDateKey, istDayStart, locationSchema, quoteSchema, ratingSchema, rescheduleSchema } from '@glocal-health/shared'
import { accessibleMemberIds, allow, collectorFor, limiter, memberAccess } from '../auth'
import { audit, badRequest, conflict, db, env, forbidden, h, id, must, page, q, signLink } from '../core'
import type { Prisma } from '../generated/prisma/client'
import { activePlan, cancelBooking, cancelMember, collectSamples, confirmBooking, couponProblem, createBooking, declineAssignment, quote, rescheduleBooking, transition } from '../services/bookings'
import { runTx } from '../services/notify'
import { startPayment } from '../services/payments'
import { recordLocation, trackingSnapshot } from '../services/tracking'
import { sniffMime, storage } from '../storage'

export const bookingRoutes = Router()
const me = (req: Express.Request) => req.user!.id

const collectorCard = { select: { id: true, employeeCode: true, vehicle: true, certification: true, rating: true, ratingCount: true, user: { select: { phone: true, profile: { select: { fullName: true } } } } } } satisfies Prisma.SampleCollectorDefaultArgs
const liveAssignment = { where: { status: { in: ['ASSIGNED', 'ACCEPTED', 'COMPLETED'] } }, orderBy: { assignedAt: 'desc' }, take: 1, include: { collector: collectorCard } } satisfies Prisma.Booking$assignmentsArgs
export const bookingDetail = {
  items: { include: { member: { select: { id: true, fullName: true, relation: true, gender: true, dateOfBirth: true } }, test: { select: { slug: true, fastingHours: true, preparation: true, turnaroundHours: true } }, package: { select: { slug: true, fastingHours: true, preparation: true, turnaroundHours: true } } } },
  history: { orderBy: { createdAt: 'asc' } },
  samples: true,
  laboratory: { select: { id: true, name: true, address: true, city: true, phone: true, lat: true, lng: true } },
  assignments: liveAssignment,
  coupon: { select: { code: true } },
  payments: { orderBy: { createdAt: 'desc' }, include: { refunds: true } },
  reports: { where: { status: 'PUBLISHED' }, select: { id: true, code: true, memberId: true, title: true } },
} satisfies Prisma.BookingInclude
type Detail = Prisma.BookingGetPayload<{ include: typeof bookingDetail }>

export const shapeBooking = ({ assignments, ...b }: Detail) => {
  const c = assignments[0]?.collector
  return { ...b, collector: c ? { id: c.id, name: c.user.profile?.fullName ?? 'Collector', phone: c.user.phone, employeeCode: c.employeeCode, vehicle: c.vehicle, certification: c.certification, rating: c.rating, ratingCount: c.ratingCount } : null }
}
const mine = async (userId: string, bid: string) => must(await db.booking.findFirst({ where: { id: bid, userId } }), 'Booking')

// ───────────── Customer ─────────────

bookingRoutes.post('/quote', h((req) => quote(me(req), quoteSchema.parse(req.body))))

bookingRoutes.get('/coupons', h(async (req) => {
  const now = new Date()
  const order = z.coerce.number().int().min(0).default(0).parse(req.query.order)
  const rows = await db.coupon.findMany({ where: { active: true, startsAt: { lte: now }, endsAt: { gt: now }, OR: [{ userId: me(req) }, { userId: null, listed: true }] }, orderBy: { value: 'desc' } })
  const sub = !!(await activePlan(me(req)))
  return Promise.all(rows.map(async (c) => ({
    id: c.id, code: c.code, title: c.title, description: c.description, type: c.type, value: c.value, maxDiscount: c.maxDiscount, minOrder: c.minOrder, endsAt: c.endsAt, personal: !!c.userId,
    // With no cart we only report problems that the cart cannot fix.
    problem: await couponProblem(db, c, me(req), order || c.minOrder, sub),
  })))
}))

bookingRoutes.post('/', limiter('book', 60_000, 20, true), h(async (req, res) => {
  const b = await createBooking(me(req), createBookingSchema.parse(req.body))
  await audit(req, 'booking.created', 'booking', b.id, { total: b.total })
  res.status(201)
  return { id: b.id, code: b.code, status: b.status, total: b.total }
}))

bookingRoutes.get('/', h(async (req) => {
  const { page: p, limit } = page(req, 50)
  const scope = z.enum(['active', 'past', 'all']).default('all').parse(req.query.scope)
  const where: Prisma.BookingWhereInput = { userId: me(req), ...(scope === 'active' && { status: { in: ACTIVE_STATUSES } }), ...(scope === 'past' && { status: { in: ['REPORT_READY', 'CANCELLED'] } }) }
  const [items, total] = await Promise.all([
    db.booking.findMany({
      where, orderBy: scope === 'active' ? { scheduledStart: 'asc' } : { createdAt: 'desc' }, skip: (p - 1) * limit, take: limit,
      select: { id: true, code: true, type: true, status: true, scheduledStart: true, scheduledEnd: true, total: true, paymentStatus: true, paymentMethod: true, rating: true, laboratory: { select: { name: true, city: true } }, items: { select: { name: true, member: { select: { fullName: true } } } } },
    }),
    db.booking.count({ where }),
  ])
  return { items, total, page: p, hasMore: p * limit < total }
}))

bookingRoutes.get('/:id', h(async (req) => {
  const b = must(await db.booking.findFirst({ where: { id: id(req), userId: me(req) }, include: bookingDetail }), 'Booking')
  // Someone who booked for a relative sees the report only while they still have access.
  const visible = await accessibleMemberIds(me(req), 'reports')
  // The laboratory's own note about the cold box stays with staff.
  const { boxNote: _n, ...out } = shapeBooking({ ...b, reports: b.reports.filter((r) => visible.includes(r.memberId)) })
  return out
}))
bookingRoutes.get('/:id/tracking', h(async (req) => {
  const b = await mine(me(req), id(req))
  return { status: b.status, destination: b.destLat != null ? { lat: b.destLat, lng: b.destLng! } : null, ...(await trackingSnapshot(b)) }
}))
bookingRoutes.post('/:id/pay', h(async (req) => startPayment(me(req), { bookingId: id(req) })))
/** A checkout link the customer can send to someone who pays for them. */
bookingRoutes.post('/:id/pay-link', h(async (req) => {
  const b = await mine(me(req), id(req))
  const p = await startPayment(me(req), { bookingId: b.id }, true)
  return { url: p.checkoutUrl, amount: p.amount, until: b.holdExpiresAt }
}))
bookingRoutes.post('/:id/pay-cash', h(async (req) => {
  const b = await mine(me(req), id(req))
  if (b.status !== 'PENDING_PAYMENT') throw conflict('This booking is already confirmed')
  await runTx(async (tx, after) => {
    await tx.booking.update({ where: { id: b.id }, data: { paymentMethod: 'CASH', holdExpiresAt: null } })
    await confirmBooking(tx, after, b.id)
  })
}))
bookingRoutes.post('/:id/cancel', h(async (req) => {
  const b = await mine(me(req), id(req))
  await cancelBooking(b.id, cancelSchema.parse(req.body).reason, { actorId: me(req), byCustomer: true })
  await audit(req, 'booking.cancelled', 'booking', b.id)
}))
bookingRoutes.post('/:id/cancel-member', h(async (req) => {
  const b = await mine(me(req), id(req))
  const { memberId, reason } = cancelMemberSchema.parse(req.body)
  await cancelMember(b.id, memberId, reason, me(req))
  await audit(req, 'booking.person_removed', 'booking', b.id, { memberId })
}))
bookingRoutes.post('/:id/reschedule', h(async (req) => {
  const b = await mine(me(req), id(req))
  await rescheduleBooking(b.id, rescheduleSchema.parse(req.body).slotId, me(req))
}))
bookingRoutes.post('/:id/rate', h(async (req) => {
  const v = ratingSchema.parse(req.body)
  const b = await mine(me(req), id(req))
  if (!['SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'TESTING', 'REPORT_READY'].includes(b.status)) throw badRequest('You can rate this after the visit')
  await db.$transaction(async (tx) => {
    const { count } = await tx.booking.updateMany({ where: { id: b.id, rating: null }, data: { rating: v.rating, ratingComment: v.comment } })
    if (!count) throw conflict('You already rated this visit')
    const a = await tx.collectorAssignment.findFirst({ where: { bookingId: b.id, status: 'COMPLETED' } })
    if (!a) return
    const c = await tx.sampleCollector.findUniqueOrThrow({ where: { id: a.collectorId } })
    await tx.sampleCollector.update({ where: { id: c.id }, data: { rating: (c.rating * c.ratingCount + v.rating) / (c.ratingCount + 1), ratingCount: c.ratingCount + 1 } })
  })
}))

// ───────────── Prescriptions ─────────────

export const prescriptionRoutes = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } })
prescriptionRoutes.get('/', h(async (req) => {
  const rows = await db.prescription.findMany({ where: { userId: me(req) }, orderBy: { createdAt: 'desc' }, omit: { fileKey: true }, include: { member: { select: { fullName: true } } } })
  const tests = await db.diagnosticTest.findMany({ where: { id: { in: rows.flatMap((r) => r.suggestedTestIds) }, active: true }, select: { id: true, slug: true, name: true, discountedPrice: true } })
  return rows.map((r) => ({ ...r, suggestedTests: tests.filter((t) => r.suggestedTestIds.includes(t.id)) }))
}))
prescriptionRoutes.post('/', limiter('upload', 60 * 60_000, 30, true), upload.single('file'), h(async (req, res) => {
  if (!req.file) throw badRequest('Choose a file')
  const mimeType = sniffMime(req.file.buffer)
  if (!mimeType) throw badRequest('Upload a PDF, JPG or PNG', 'FILE_TYPE')
  const memberId = z.uuid().optional().parse(req.body.memberId || undefined)
  if (memberId) await memberAccess(me(req), memberId, 'book')
  const fileKey = await storage.save('prescriptions', req.file.buffer)
  const p = await db.prescription.create({ data: { userId: me(req), memberId, fileKey, fileName: req.file.originalname.replace(/[^\w.\- ]/g, '_').slice(-100), mimeType, size: req.file.size }, omit: { fileKey: true } })
  res.status(201)
  return p
}))
prescriptionRoutes.get('/:id/link', h(async (req) => {
  const p = must(await db.prescription.findFirst({ where: { id: id(req), userId: me(req) } }), 'Prescription')
  return { url: `${env.PUBLIC_API_URL}/files/${signLink({ kind: 'prescription', id: p.id }, 300)}` }
}))
prescriptionRoutes.delete('/:id', h(async (req) => {
  const p = must(await db.prescription.findFirst({ where: { id: id(req), userId: me(req) }, include: { _count: { select: { bookings: true } } } }), 'Prescription')
  if (p._count.bookings) throw conflict('This prescription belongs to a booking')
  await db.prescription.delete({ where: { id: p.id } })
  await storage.remove(p.fileKey)
}))

// ───────────── Collector app ─────────────

export const collectorRoutes = Router()
collectorRoutes.use(allow('collector.work'))

const jobInclude = {
  items: { where: { cancelledAt: null }, include: { member: { select: { id: true, fullName: true, gender: true, dateOfBirth: true } }, test: { select: { fastingHours: true } }, package: { select: { fastingHours: true } } } },
  samples: true, laboratory: { select: { name: true, address: true, lat: true, lng: true } },
  user: { select: { phone: true, profile: { select: { fullName: true } } } },
} satisfies Prisma.BookingInclude
/** The collection code is never sent to the collector: the customer reads it out. */
const shapeJob = ({ collectionCode: _c, collectionAttempts: _a, user, ...b }: Prisma.BookingGetPayload<{ include: typeof jobInclude }>) => ({
  ...b, customer: { name: user.profile?.fullName ?? 'Customer', phone: user.phone }, cashDue: b.paymentMethod === 'CASH' && b.paymentStatus === 'PENDING' ? b.total : 0,
})

collectorRoutes.get('/me', h(async (req) => {
  const c = await collectorFor(req)
  const start = istDayStart(istDateKey())
  const today = { gte: start, lt: new Date(start.getTime() + 86400_000) }
  const [u, lab, done, open, cash] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: me(req) }, include: { profile: true } }),
    db.laboratory.findUniqueOrThrow({ where: { id: c.laboratoryId }, select: { name: true, address: true, phone: true } }),
    db.collectorAssignment.count({ where: { collectorId: c.id, status: 'COMPLETED', endedAt: today } }),
    db.collectorAssignment.count({ where: { collectorId: c.id, status: { in: ['ASSIGNED', 'ACCEPTED'] } } }),
    db.payment.aggregate({ where: { provider: 'CASH', paidAt: today, booking: { assignments: { some: { collectorId: c.id, status: 'COMPLETED' } } } }, _sum: { amount: true } }),
  ])
  return { ...c, name: u.profile?.fullName, phone: u.phone, laboratory: lab, today: { done, open, cash: cash._sum.amount ?? 0 } }
}))
collectorRoutes.post('/online', h(async (req) => {
  const { online } = z.object({ online: z.boolean() }).parse(req.body)
  await db.sampleCollector.update({ where: { id: (await collectorFor(req)).id }, data: { online } })
}))
/** Finished jobs hold a home address and phone number, so they stay visible for one day only. */
const recentlyDone = () => ({ status: 'COMPLETED' as const, endedAt: { gte: new Date(Date.now() - 86400_000) } })
collectorRoutes.get('/jobs', h(async (req) => {
  const c = await collectorFor(req)
  const done = q(req, 'scope') === 'done'
  const rows = await db.collectorAssignment.findMany({
    where: { collectorId: c.id, ...(done ? recentlyDone() : { status: { in: ['ASSIGNED', 'ACCEPTED'] } }) },
    orderBy: done ? { endedAt: 'desc' } : { booking: { scheduledStart: 'asc' } }, take: 50, include: { booking: { include: jobInclude } },
  })
  return rows.map((a) => ({ ...shapeJob(a.booking), assignmentStatus: a.status }))
}))
const myJob = async (req: Parameters<typeof collectorFor>[0], allowDone = false) => {
  const c = await collectorFor(req)
  const a = await db.collectorAssignment.findFirst({ where: { bookingId: id(req), collectorId: c.id, OR: [{ status: { in: ['ASSIGNED', 'ACCEPTED'] } }, ...(allowDone ? [recentlyDone()] : [])] }, orderBy: { assignedAt: 'desc' }, include: { booking: { include: jobInclude } } })
  return { c, a: must(a, 'Job') }
}
collectorRoutes.get('/jobs/:id', h(async (req) => {
  const { a } = await myJob(req, true)
  return { ...shapeJob(a.booking), assignmentStatus: a.status }
}))
collectorRoutes.post('/jobs/:id/accept', h(async (req) => {
  const { a } = await myJob(req)
  await db.collectorAssignment.updateMany({ where: { id: a.id, status: 'ASSIGNED' }, data: { status: 'ACCEPTED', acceptedAt: new Date() } })
}))
collectorRoutes.post('/jobs/:id/decline', h(async (req) => {
  const { c, a } = await myJob(req)
  if (a.booking.status !== 'COLLECTOR_ASSIGNED') throw conflict('You have already started this trip. Call operations instead.')
  await declineAssignment(a.bookingId, c.id, me(req), cancelSchema.parse(req.body).reason)
}))
collectorRoutes.post('/jobs/:id/start', h(async (req) => {
  const { c, a } = await myJob(req)
  const busy = await db.collectorAssignment.findFirst({ where: { collectorId: c.id, status: 'ACCEPTED', bookingId: { not: a.bookingId }, booking: { status: { in: ['COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED'] } } } })
  if (busy) throw conflict('Finish your current visit first')
  await runTx(async (tx, after) => {
    await tx.collectorAssignment.update({ where: { id: a.id }, data: { status: 'ACCEPTED', acceptedAt: a.acceptedAt ?? new Date() } })
    await transition(tx, after, a.bookingId, 'COLLECTOR_EN_ROUTE', { actorId: me(req) })
  })
}))
collectorRoutes.post('/jobs/:id/arrive', h(async (req) => {
  const { a } = await myJob(req)
  await runTx((tx, after) => transition(tx, after, a.bookingId, 'COLLECTOR_ARRIVED', { actorId: me(req) }))
}))
collectorRoutes.post('/jobs/:id/collect', limiter('collect', 10 * 60_000, 15, true), h(async (req) => {
  const { c, a } = await myJob(req)
  await collectSamples(a.bookingId, c.id, me(req), collectSchema.parse(req.body))
  await audit(req, 'sample.collected', 'booking', a.bookingId)
}))
collectorRoutes.post('/jobs/:id/location', h(async (req) => {
  const { c, a } = await myJob(req)
  if (a.booking.status !== 'COLLECTOR_EN_ROUTE') throw forbidden('Location is shared only while you are on the way')
  await recordLocation(c.id, a.booking, locationSchema.parse(req.body))
}))
