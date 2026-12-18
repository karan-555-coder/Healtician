import {
  BOOKING_STATUS_LABELS, CUSTOMER_CANCELLABLE, PRICING, RESCHEDULABLE, canTransition, formatMoney, istDateKey, istDayStart,
  coldBoxOk, type BookingStatus, type CreateBookingInput, type QuoteInput,
} from '@glocal-health/shared'
import { memberAccess } from '../auth'
import { AppError, badRequest, conflict, db, env, must, randomDigits, readableCode, safeEqual, type Tx } from '../core'
import { createMissing, lock, lockRow } from '../database'
import type { Booking, Coupon } from '../generated/prisma/client'
import { enqueue, notify, realtime, runTx, type Notice } from './notify'
import { queueRefund } from './payments'

type After = (fn: () => unknown) => void
const HOLD_MS = 15 * 60_000
/** Same-day bookings need this much notice. */
export const LEAD_MS = 60 * 60_000

// ───────────── Slots ─────────────

const HOME_HOURS = [6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18]
const CENTRE_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]

/** Keeps a rolling window of hourly slots. Safe to run repeatedly and in parallel. */
export const ensureSlots = async (days = 10) => {
  const labs = await db.laboratory.findMany({ where: { active: true }, include: { _count: { select: { collectors: { where: { active: true } } } } } })
  const data = labs.flatMap((lab) =>
    Array.from({ length: days }, (_, d) => istDateKey(new Date(Date.now() + d * 86400_000))).flatMap((day) =>
      (lab.kind === 'LAB' ? HOME_HOURS : CENTRE_HOURS).map((hour) => {
        const startAt = new Date(istDayStart(day).getTime() + hour * 3600_000)
        return { laboratoryId: lab.id, startAt, endAt: new Date(startAt.getTime() + 3600_000), capacity: lab.kind === 'LAB' ? Math.max(2, lab._count.collectors * 2) : 4 }
      }),
    ),
  )
  await createMissing(db, 'collectionSlot', data, { startAt: { gte: istDayStart(istDateKey()) } }, (s) => `${s.laboratoryId}:${s.startAt.getTime()}`)
}

export const labForPincode = async (pincode: string) => {
  const area = await db.serviceArea.findUnique({ where: { pincode }, include: { laboratory: true } })
  return area?.laboratory.active ? area.laboratory : null
}

export const listSlots = async (laboratoryId: string, day: string) => {
  const from = istDayStart(day)
  const slots = await db.collectionSlot.findMany({
    where: { laboratoryId, active: true, startAt: { gte: from, lt: new Date(from.getTime() + 86400_000) } },
    orderBy: { startAt: 'asc' },
  })
  const earliest = Date.now() + LEAD_MS
  return slots.map((s) => ({ id: s.id, startAt: s.startAt, endAt: s.endAt, available: s.startAt.getTime() > earliest && s.booked < s.capacity, left: Math.max(0, s.capacity - s.booked) }))
}

const takeSlot = async (tx: Tx, slotId: string, laboratoryId: string) => {
  const { count } = await tx.collectionSlot.updateMany({
    where: { id: slotId, laboratoryId, active: true, startAt: { gt: new Date(Date.now() + LEAD_MS) }, booked: { lt: db.collectionSlot.fields.capacity } },
    data: { booked: { increment: 1 } },
  })
  if (!count) throw conflict('That time slot was just taken. Please choose another.', 'SLOT_UNAVAILABLE')
  return tx.collectionSlot.findUniqueOrThrow({ where: { id: slotId } })
}
const freeSlot = (tx: Tx, slotId: string) => tx.collectionSlot.updateMany({ where: { id: slotId, booked: { gt: 0 } }, data: { booked: { decrement: 1 } } })

// ───────────── Pricing ─────────────

export const activePlan = (userId: string, client: Tx = db) =>
  client.subscription.findFirst({
    where: { userId, status: 'ACTIVE', startsAt: { lte: new Date() }, endsAt: { gt: new Date() } },
    include: { plan: true }, orderBy: { endsAt: 'desc' },
  })

/** Returns why a coupon cannot be used, or null when it can. */
export const couponProblem = async (tx: Tx, c: Coupon | null, userId: string, orderValue: number, subscribed: boolean): Promise<string | null> => {
  const now = new Date()
  if (!c || !c.active || (c.userId && c.userId !== userId)) return 'This coupon code is not valid'
  if (c.startsAt > now) return 'This coupon is not active yet'
  if (c.endsAt < now) return 'This coupon has expired'
  if (c.usageLimit !== null && c.usedCount >= c.usageLimit) return 'This coupon has been fully used'
  if (orderValue < c.minOrder) return `Add ${formatMoney(c.minOrder - orderValue)} more to use this coupon`
  if (c.subscriberOnly && !subscribed) return 'This coupon is for members only'
  if ((await tx.couponRedemption.count({ where: { couponId: c.id, userId } })) >= c.perUserLimit) return 'You have already used this coupon'
  if (c.firstBookingOnly && (await tx.booking.count({ where: { userId, status: { not: 'CANCELLED' } } }))) return 'This coupon is for your first booking only'
  return null
}
export const couponValue = (c: Pick<Coupon, 'type' | 'value' | 'maxDiscount'>, amount: number) =>
  Math.min(amount, c.maxDiscount ?? Infinity, c.type === 'PERCENT' ? Math.floor((amount * c.value) / 100) : c.value)

export const priceOrder = (i: { mrp: number; price: number; planPercent: number; coupon: Pick<Coupon, 'type' | 'value' | 'maxDiscount'> | null; home: boolean; printedCopy?: boolean; taxPercent: number }) => {
  const planDiscount = Math.floor((i.price * i.planPercent) / 100)
  const couponDiscount = i.coupon ? couponValue(i.coupon, i.price - planDiscount) : 0
  const net = i.price - planDiscount - couponDiscount
  const collectionFee = i.home && net < PRICING.freeCollectionFrom ? PRICING.collectionFee : 0
  const printFee = i.home && i.printedCopy ? PRICING.printedCopyFee : 0
  const tax = Math.round(((net + collectionFee + printFee) * i.taxPercent) / 100)
  return { subtotal: i.mrp, itemDiscount: i.mrp - i.price, planDiscount, couponDiscount, collectionFee, printFee, tax, total: net + collectionFee + printFee + tax }
}

export const quote = async (userId: string, input: QuoteInput, client: Tx = db) => {
  const home = input.type === 'HOME_COLLECTION'
  const ids = (kind: string) => input.items.filter((i) => i.kind === kind).map((i) => i.id)
  const [tests, packages] = await Promise.all([
    client.diagnosticTest.findMany({ where: { id: { in: ids('TEST') }, active: true }, include: { centres: input.laboratoryId ? { where: { laboratoryId: input.laboratoryId } } : false } }),
    client.testPackage.findMany({ where: { id: { in: ids('PACKAGE') }, active: true } }),
  ])
  const memberIds = [...new Set(input.items.flatMap((i) => i.memberIds))]
  const members = await Promise.all(memberIds.map((m) => memberAccess(userId, m, 'book', client)))

  const lines = input.items.flatMap((i) => {
    const test = i.kind === 'TEST' ? tests.find((t) => t.id === i.id) : undefined
    const item = test ?? packages.find((p) => p.id === i.id)
    if (!item) throw conflict('An item in your cart is no longer available. Remove it to continue.', 'ITEM_UNAVAILABLE', { id: i.id })
    if (home && test?.modality) throw badRequest(`${test.name} needs a visit to an imaging centre`, 'WRONG_TYPE')
    if (!home && !test?.modality) throw badRequest(`${item.name} is collected at home`, 'WRONG_TYPE')
    let price = item.discountedPrice
    if (!home && input.laboratoryId) {
      const centre = (test as unknown as { centres: { price: number }[] }).centres[0]
      if (!centre) throw conflict(`${item.name} is not offered at this centre`, 'ITEM_UNAVAILABLE')
      price = centre.price
    }
    return [...new Set(i.memberIds)].map((memberId) => ({
      kind: i.kind, itemId: i.id, memberId, memberName: members.find((m) => m.id === memberId)!.fullName,
      name: item.name, mrp: Math.max(item.price, price), price, sampleTypes: item.sampleType.split(',').map((s) => s.trim()),
      fastingHours: item.fastingHours, turnaroundHours: item.turnaroundHours, requiresPrescription: test?.requiresPrescription ?? false,
    }))
  })

  const mrp = lines.reduce((s, l) => s + l.mrp, 0)
  const price = lines.reduce((s, l) => s + l.price, 0)
  const sub = await activePlan(userId, client)
  let coupon: Coupon | null = null
  let couponError: string | null = null
  if (input.couponCode) {
    const found = await client.coupon.findUnique({ where: { code: input.couponCode } })
    couponError = await couponProblem(client, found, userId, price, !!sub)
    if (!couponError) coupon = found
  }
  return {
    lines,
    ...priceOrder({ mrp, price, planPercent: sub?.plan.discountPercent ?? 0, coupon, home, printedCopy: input.printedCopy, taxPercent: env.TAX_RATE_PERCENT }),
    planName: sub?.plan.name ?? null,
    coupon: coupon && { id: coupon.id, code: coupon.code, title: coupon.title },
    couponError,
    fastingHours: Math.max(0, ...lines.map((l) => l.fastingHours)),
    turnaroundHours: Math.max(0, ...lines.map((l) => l.turnaroundHours)),
    requiresPrescription: lines.some((l) => l.requiresPrescription),
  }
}

// ───────────── Lifecycle ─────────────

const NOTICES: Partial<Record<BookingStatus, (b: Booking) => Omit<Notice, 'type' | 'link'>>> = {
  CONFIRMED: (b) => ({ title: 'Booking confirmed', body: `${b.code} is confirmed.` }),
  COLLECTOR_ASSIGNED: (b) => ({ title: 'Collector assigned', body: `We have assigned a collector to ${b.code}.` }),
  COLLECTOR_EN_ROUTE: () => ({ title: 'Your collector is on the way', body: 'Follow them live on the map.' }),
  COLLECTOR_ARRIVED: () => ({ title: 'Your collector has arrived', body: 'Share the 4-digit code after your sample is taken.' }),
  SAMPLE_COLLECTED: (b) => ({ title: 'Sample collected', body: `Samples for ${b.code} are on their way to the lab.` }),
  SAMPLE_RECEIVED: () => ({ title: 'Sample reached the lab', body: 'Testing starts soon.' }),
  REPORT_READY: () => ({ title: 'Your report is ready', body: 'Open it to see each value explained.' }),
  CANCELLED: (b) => ({ title: 'Booking cancelled', body: `${b.code} was cancelled.` }),
}

/** Serialises changes to one booking. Read the row again after taking it. */
export const lockBooking = (tx: Tx, bookingId: string) => lockRow(tx, 'bookings', bookingId)

/** Sets the promised report time: the slowest test on the booking decides. */
const promiseReport = async (tx: Tx, bookingId: string, from: Date) => {
  const items = await tx.bookingItem.findMany({ where: { bookingId, cancelledAt: null }, select: { test: { select: { turnaroundHours: true } }, package: { select: { turnaroundHours: true } } } })
  const hours = Math.max(0, ...items.map((i) => i.test?.turnaroundHours ?? i.package?.turnaroundHours ?? 24))
  const reportDueAt = new Date(from.getTime() + hours * 3600_000)
  await tx.booking.update({ where: { id: bookingId }, data: { reportDueAt } })
  return reportDueAt
}

/** The only function that changes a booking's status. */
export const transition = async (tx: Tx, after: After, bookingId: string, to: BookingStatus, opts: { actorId?: string; note?: string; silent?: boolean } = {}) => {
  const b = must(await tx.booking.findUnique({ where: { id: bookingId } }), 'Booking')
  if (!canTransition(b.type, b.status, to))
    throw conflict(`A booking cannot move from "${BOOKING_STATUS_LABELS[b.status]}" to "${BOOKING_STATUS_LABELS[to]}"`, 'INVALID_TRANSITION')
  const { count } = await tx.booking.updateMany({ where: { id: b.id, status: b.status }, data: { status: to } })
  if (!count) throw conflict('Someone else just updated this booking. Refresh and try again.', 'STALE')
  await tx.bookingStatusHistory.create({ data: { bookingId: b.id, status: to, actorId: opts.actorId, note: opts.note } })
  if (to === 'SAMPLE_COLLECTED' || to === 'CHECKED_IN') {
    const due = await promiseReport(tx, b.id, new Date())
    await enqueue(tx, 'report-late', { bookingId: b.id, due: due.getTime() }, { runAt: due, dedupeKey: `late:${b.id}:${due.getTime()}` })
  }
  const n = NOTICES[to]?.(b)
  if (n && !opts.silent) await notify(tx, after, b.userId, { type: 'BOOKING', ...n, link: to === 'COLLECTOR_EN_ROUTE' ? `/tracking/${b.id}` : to === 'REPORT_READY' ? '/reports' : `/booking/${b.id}` })
  after(() => {
    realtime.emit(`booking:${b.id}`, 'booking:status', { bookingId: b.id, status: to })
    realtime.emit('ops', 'booking:status', { bookingId: b.id, status: to })
  })
  return { ...b, status: to }
}

export const confirmBooking = async (tx: Tx, after: After, bookingId: string) => {
  const b = await transition(tx, after, bookingId, 'CONFIRMED')
  await afterConfirmed(tx, b)
}
/** 6 am on the day, or 8 pm the evening before an early visit. */
export const visitNoticeAt = (start: Date) => {
  const day = istDayStart(istDateKey(start)).getTime()
  return new Date(start.getTime() < day + 8 * 3600_000 ? day - 4 * 3600_000 : day + 6 * 3600_000)
}
const afterConfirmed = async (tx: Tx, b: Booking) => {
  await promiseReport(tx, b.id, b.scheduledEnd)
  if (b.type === 'HOME_COLLECTION') await enqueue(tx, 'visit-notice', { bookingId: b.id, start: b.scheduledStart.getTime() }, { runAt: visitNoticeAt(b.scheduledStart), dedupeKey: `visit:${b.id}:${b.scheduledStart.getTime()}` })
  if (b.type === 'HOME_COLLECTION') await enqueue(tx, 'assign-collector', { bookingId: b.id })
  await enqueue(tx, 'booking-reminder', { bookingId: b.id }, { runAt: new Date(b.scheduledStart.getTime() - 12 * 3600_000), dedupeKey: `remind:${b.id}:${b.scheduledStart.getTime()}` })
}

/** `actorId` differs from `userId` when operations books by phone for the customer. */
export const createBooking = async (userId: string, input: CreateBookingInput, actorId = userId) =>
  runTx(async (tx, after) => {
    // One order at a time per user: makes idempotency, first-order and per-user coupon rules race-free.
    await lock(tx, `order:${userId}`)
    const repeat = await tx.booking.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } } })
    if (repeat) return repeat

    const pricing = await quote(userId, input, tx)
    if (pricing.couponError) throw badRequest(pricing.couponError, 'COUPON_INVALID')
    if (pricing.total !== input.expectedTotal)
      throw conflict(`The price changed to ${formatMoney(pricing.total)}. Please review your order.`, 'PRICE_CHANGED', { total: pricing.total })
    if (input.prescriptionId) must(await tx.prescription.findFirst({ where: { id: input.prescriptionId, userId } }), 'Prescription')
    else if (pricing.requiresPrescription) throw badRequest('Upload a prescription for this scan', 'PRESCRIPTION_REQUIRED')

    let laboratoryId = input.laboratoryId!
    const address = input.type === 'HOME_COLLECTION' ? must(await tx.address.findFirst({ where: { id: input.addressId, userId, deletedAt: null } }), 'Address') : null
    if (address) {
      const area = await tx.serviceArea.findUnique({ where: { pincode: address.pincode }, include: { laboratory: true } })
      if (!area?.laboratory.active) throw badRequest(`We do not collect samples in ${address.pincode} yet`, 'NOT_SERVICEABLE')
      laboratoryId = area.laboratoryId
    }
    const slot = await takeSlot(tx, input.slotId, laboratoryId)

    if (pricing.coupon) {
      const { count } = await tx.coupon.updateMany({
        where: { id: pricing.coupon.id, OR: [{ usageLimit: null }, { usedCount: { lt: db.coupon.fields.usageLimit } }] },
        data: { usedCount: { increment: 1 } },
      })
      if (!count) throw badRequest('This coupon has been fully used', 'COUPON_INVALID')
    }

    const payOnline = input.paymentMethod === 'ONLINE' && pricing.total > 0
    const samples = new Map<string, { memberId: string; sampleType: string; laboratoryId: string }>()
    if (address) for (const l of pricing.lines) for (const s of l.sampleTypes) samples.set(`${l.memberId}:${s}`, { memberId: l.memberId, sampleType: s, laboratoryId })

    const b = await tx.booking.create({
      data: {
        code: `HC${readableCode(8)}`, userId, type: input.type, status: payOnline ? 'PENDING_PAYMENT' : 'CONFIRMED',
        laboratoryId, slotId: slot.id, scheduledStart: slot.startAt, scheduledEnd: slot.endAt,
        addressId: address?.id, destLat: address?.lat, destLng: address?.lng,
        addressSnapshot: address ? { label: address.label, line1: address.line1, line2: address.line2, landmark: address.landmark, city: address.city, state: address.state, pincode: address.pincode } : undefined,
        subtotal: pricing.subtotal, itemDiscount: pricing.itemDiscount, couponDiscount: pricing.couponDiscount, planDiscount: pricing.planDiscount,
        collectionFee: pricing.collectionFee, printFee: pricing.printFee, tax: pricing.tax, total: pricing.total,
        couponId: pricing.coupon?.id, paymentMethod: input.paymentMethod, paymentStatus: pricing.total === 0 ? 'PAID' : 'PENDING',
        collectionCode: randomDigits(4), prescriptionId: input.prescriptionId, notes: input.notes, idempotencyKey: input.idempotencyKey,
        holdExpiresAt: payOnline ? new Date(Date.now() + HOLD_MS) : null,
        items: { create: pricing.lines.map((l) => ({ memberId: l.memberId, testId: l.kind === 'TEST' ? l.itemId : null, packageId: l.kind === 'PACKAGE' ? l.itemId : null, name: l.name, mrp: l.mrp, price: l.price })) },
        samples: { create: [...samples.values()] },
        history: { create: { status: payOnline ? 'PENDING_PAYMENT' : 'CONFIRMED', actorId, note: actorId === userId ? null : 'Booked by phone' } },
      },
    })
    if (pricing.coupon) await tx.couponRedemption.create({ data: { couponId: pricing.coupon.id, userId, bookingId: b.id } })
    if (payOnline) await enqueue(tx, 'expire-hold', { bookingId: b.id }, { runAt: b.holdExpiresAt!, dedupeKey: `hold:${b.id}` })
    else {
      await notify(tx, after, userId, { type: 'BOOKING', ...NOTICES.CONFIRMED!(b), link: `/booking/${b.id}` })
      await afterConfirmed(tx, b)
    }
    after(() => realtime.emit('ops', 'booking:new', { bookingId: b.id }))
    return b
  })

const tellCollector = async (tx: Tx, after: After, bookingId: string, title: string, body: string, link: string) => {
  const a = await tx.collectorAssignment.findFirst({ where: { bookingId, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, include: { collector: { select: { userId: true } } } })
  if (a) await notify(tx, after, a.collector.userId, { type: 'ASSIGNMENT', title, body, link })
}

/** What one person's tests cost after their share of the order's discounts. */
export const memberShare = (b: { planDiscount: number; couponDiscount: number; tax: number }, theirs: number, all: number) => {
  const part = (n: number) => (all ? Math.round((n * theirs) / all) : 0)
  const plan = part(b.planDiscount), coupon = Math.min(part(b.couponDiscount), theirs - plan), tax = part(b.tax)
  return { plan, coupon, tax, total: theirs - plan - coupon + tax }
}
const BEFORE_COLLECTION: BookingStatus[] = ['CONFIRMED', 'COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED']

/** Takes one person off a booking and returns their share. Fees for the visit stay, because the visit still happens. */
export const cancelMember = async (bookingId: string, memberId: string, reason: string, actorId: string) =>
  runTx(async (tx, after) => {
    await lockBooking(tx, bookingId)
    const b = must(await tx.booking.findUnique({ where: { id: bookingId }, include: { items: { where: { cancelledAt: null }, include: { member: { select: { fullName: true } } } }, samples: true } }), 'Booking')
    if (b.status === 'PENDING_PAYMENT') throw conflict('Finish or cancel the payment first', 'PAYMENT_PENDING')
    if (!CUSTOMER_CANCELLABLE.includes(b.status)) throw conflict('The laboratory has already started testing, so nobody can be taken off.', 'TOO_LATE')
    const theirs = b.items.filter((i) => i.memberId === memberId)
    const name = must(theirs[0], 'Person').member.fullName
    if (theirs.length === b.items.length) throw conflict('This is the only person on the booking. Cancel the whole booking instead.', 'LAST_PERSON')
    const rest = b.samples.filter((s) => s.memberId !== memberId)
    if (BEFORE_COLLECTION.includes(b.status) && rest.length && !rest.some((s) => s.status === 'PENDING')) throw conflict('Only this person still needs a sample. Please contact support to change this booking.', 'LAST_SAMPLE')
    const sum = (f: (i: (typeof theirs)[number]) => number, l = theirs) => l.reduce((n, i) => n + f(i), 0)
    const share = memberShare(b, sum((i) => i.price), sum((i) => i.price, b.items))
    await tx.bookingItem.updateMany({ where: { bookingId, memberId, cancelledAt: null }, data: { cancelledAt: new Date() } })
    await tx.sample.deleteMany({ where: { bookingId, memberId, status: 'PENDING' } })
    await tx.sample.updateMany({ where: { bookingId, memberId }, data: { status: 'REJECTED', rejectionReason: 'Taken off the booking. Do not test.' } })
    await tx.booking.update({
      where: { id: b.id },
      data: { subtotal: b.subtotal - sum((i) => i.mrp), itemDiscount: b.itemDiscount - sum((i) => i.mrp - i.price), planDiscount: b.planDiscount - share.plan, couponDiscount: b.couponDiscount - share.coupon, tax: b.tax - share.tax, total: b.total - share.total },
    })
    await tx.bookingStatusHistory.create({ data: { bookingId, status: b.status, actorId, note: `${name} taken off: ${reason}` } })
    const paid = await tx.payment.findFirst({ where: { bookingId, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] } } })
    if (paid) await queueRefund(tx, paid.id, Math.min(share.total, paid.amount - paid.refundedAmount), reason, actorId)
    await notify(tx, after, b.userId, { type: 'BOOKING', title: 'Booking changed', body: `${name} was taken off ${b.code}.${paid && share.total ? ` ${formatMoney(share.total)} will be refunded.` : ''}`, link: `/booking/${b.id}` })
    await tellCollector(tx, after, b.id, 'Visit changed', `One person was taken off ${b.code}. Check the list before you collect.`, `/collector/job/${b.id}`)
    after(() => realtime.emit(`booking:${b.id}`, 'booking:status', { bookingId: b.id, status: b.status }))
  })

export const cancelBooking = async (bookingId: string, reason: string, opts: { actorId?: string; byCustomer?: boolean; holdOnly?: boolean } = {}) =>
  runTx(async (tx, after) => {
    await lockBooking(tx, bookingId)
    const b = must(await tx.booking.findUnique({ where: { id: bookingId } }), 'Booking')
    if (opts.holdOnly && b.status !== 'PENDING_PAYMENT') return b
    if (opts.byCustomer && !CUSTOMER_CANCELLABLE.includes(b.status))
      throw conflict('The laboratory has already started testing, so this booking cannot be cancelled.', 'TOO_LATE')
    const out = await transition(tx, after, b.id, 'CANCELLED', { actorId: opts.actorId, note: reason })
    await tx.booking.update({ where: { id: b.id }, data: { cancelReason: reason, holdExpiresAt: null } })
    await freeSlot(tx, b.slotId)
    await tellCollector(tx, after, b.id, 'Visit cancelled', `${b.code} was cancelled. Do not go to this address.`, '/collector')
    await tx.collectorAssignment.updateMany({ where: { bookingId: b.id, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'CANCELLED', endedAt: new Date() } })
    const redemption = await tx.couponRedemption.findUnique({ where: { bookingId: b.id } })
    if (redemption) {
      await tx.couponRedemption.delete({ where: { id: redemption.id } })
      await tx.coupon.update({ where: { id: redemption.couponId }, data: { usedCount: { decrement: 1 } } })
    }
    const paid = await tx.payment.findFirst({ where: { bookingId: b.id, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] } } })
    if (paid) await queueRefund(tx, paid.id, paid.amount - paid.refundedAmount, reason, opts.actorId)
    return out
  })

export const rescheduleBooking = async (bookingId: string, slotId: string, actorId: string) =>
  runTx(async (tx, after) => {
    const b = must(await tx.booking.findUnique({ where: { id: bookingId } }), 'Booking')
    if (!RESCHEDULABLE.includes(b.status)) throw conflict('This booking can no longer be moved', 'TOO_LATE')
    if (b.slotId === slotId) throw badRequest('Choose a different time')
    const slot = await takeSlot(tx, slotId, b.laboratoryId)
    await freeSlot(tx, b.slotId)
    if (b.status === 'COLLECTOR_ASSIGNED') {
      await tx.collectorAssignment.updateMany({ where: { bookingId: b.id, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'CANCELLED', endedAt: new Date() } })
      await transition(tx, after, b.id, 'CONFIRMED', { actorId, note: 'Rescheduled', silent: true })
    } else await tx.bookingStatusHistory.create({ data: { bookingId: b.id, status: b.status, actorId, note: 'Rescheduled' } })
    const out = await tx.booking.update({ where: { id: b.id }, data: { slotId, scheduledStart: slot.startAt, scheduledEnd: slot.endAt } })
    await afterConfirmed(tx, out)
    await notify(tx, after, b.userId, { type: 'BOOKING', title: 'Booking moved', body: `${b.code} has a new time.`, link: `/booking/${b.id}` })
    return out
  })

// ───────────── Collector assignment ─────────────

export const assignCollector = async (bookingId: string, collectorId: string, actorId?: string) =>
  runTx(async (tx, after) => {
    const b = must(await tx.booking.findUnique({ where: { id: bookingId } }), 'Booking')
    const c = must(await tx.sampleCollector.findFirst({ where: { id: collectorId, active: true } }), 'Collector')
    if (c.laboratoryId !== b.laboratoryId) throw badRequest('This collector works for another laboratory')
    if (b.status === 'COLLECTOR_ASSIGNED' || b.status === 'COLLECTOR_EN_ROUTE') {
      await tx.collectorAssignment.updateMany({ where: { bookingId, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'CANCELLED', endedAt: new Date() } })
      await transition(tx, after, b.id, 'CONFIRMED', { actorId, note: 'Reassigning collector', silent: true })
    }
    await transition(tx, after, b.id, 'COLLECTOR_ASSIGNED', { actorId })
    await tx.collectorAssignment.create({ data: { bookingId, collectorId } })
    await notify(tx, after, c.userId, { type: 'ASSIGNMENT', title: 'New collection', body: `${b.code} has been assigned to you.`, link: `/collector/job/${b.id}` })
  })

type Covered = { areas: { pincode: string; area: { city: string } }[] }
export const COVER_INCLUDE = { areas: { select: { pincode: true, area: { select: { city: true } } } } } as const
export const COVER_ORDER = ['PINCODE', 'NEARBY', 'ANYWHERE', 'OTHER'] as const
/** PINCODE covers this address, NEARBY works in the same district, ANYWHERE has no area set, OTHER works elsewhere. */
export const coverage = (c: Covered, place: { pincode: string; city: string } | null): (typeof COVER_ORDER)[number] =>
  !c.areas.length ? 'ANYWHERE' : !place ? 'OTHER' : c.areas.some((a) => a.pincode === place.pincode) ? 'PINCODE' : c.areas.some((a) => a.area.city === place.city) ? 'NEARBY' : 'OTHER'
export const placeOf = async (b: Pick<Booking, 'addressSnapshot'>) => {
  const pincode = (b.addressSnapshot as { pincode?: string } | null)?.pincode
  return pincode ? db.serviceArea.findUnique({ where: { pincode } }) : null
}

/** Picks the collector for that pincode, then one from the same district. Within each group the least busy goes first. Never someone who declined. */
export const autoAssign = async (bookingId: string) => {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { assignments: { where: { status: 'DECLINED' } } } })
  if (!b || b.status !== 'CONFIRMED' || b.type !== 'HOME_COLLECTION') return
  const open = { in: ['ASSIGNED', 'ACCEPTED'] as ('ASSIGNED' | 'ACCEPTED')[] }
  const place = await placeOf(b)
  const collectors = await db.sampleCollector.findMany({
    where: { laboratoryId: b.laboratoryId, active: true, user: { status: 'ACTIVE' }, id: { notIn: b.assignments.map((a) => a.collectorId) }, OR: [{ areas: { none: {} } }, ...(place ? [{ areas: { some: { area: { city: place.city } } } }] : [])] },
    include: { ...COVER_INCLUDE, assignments: { where: { status: open }, include: { booking: { select: { scheduledStart: true } } } } },
  })
  const day = istDateKey(b.scheduledStart)
  const ranked = collectors
    .map((c) => ({
      id: c.id,
      tier: COVER_ORDER.indexOf(coverage(c, place)),
      same: c.assignments.filter((a) => a.booking.scheduledStart.getTime() === b.scheduledStart.getTime()).length,
      day: c.assignments.filter((a) => istDateKey(a.booking.scheduledStart) === day).length,
    }))
    .filter((c) => c.same < 2)
    .sort((x, y) => x.tier - y.tier || x.same - y.same || x.day - y.day)
  if (ranked[0]) await assignCollector(b.id, ranked[0].id)
  else realtime.emit('ops', 'booking:unassigned', { bookingId: b.id, code: b.code })
}

export const declineAssignment = async (bookingId: string, collectorId: string, actorId: string, reason: string) =>
  runTx(async (tx, after) => {
    const { count } = await tx.collectorAssignment.updateMany({ where: { bookingId, collectorId, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'DECLINED', endedAt: new Date() } })
    if (!count) throw conflict('This job is no longer yours')
    await transition(tx, after, bookingId, 'CONFIRMED', { actorId, note: `Collector declined: ${reason}`, silent: true })
    await enqueue(tx, 'assign-collector', { bookingId })
  })

export const MAX_CODE_TRIES = 5
/** Counted outside the main transaction, so a wrong guess is never rolled back. Operations can issue a new code. */
const checkVisitCode = async (bookingId: string, code: string) => {
  const locked = new AppError(423, 'CODE_LOCKED', 'Too many wrong codes. Call operations for a new one.')
  const { count } = await db.booking.updateMany({ where: { id: bookingId, collectionAttempts: { lt: MAX_CODE_TRIES } }, data: { collectionAttempts: { increment: 1 } } })
  if (!count) throw locked
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId } })
  if (safeEqual(b.collectionCode, code)) {
    await db.booking.update({ where: { id: bookingId }, data: { collectionAttempts: 0 } })
    return
  }
  if (b.collectionAttempts < MAX_CODE_TRIES) throw badRequest('That code does not match. Ask the customer to read it again.', 'CODE_WRONG')
  await runTx((tx, after) => notify(tx, after, b.userId, { type: 'BOOKING', title: 'Visit code blocked', body: `The wrong code was entered ${MAX_CODE_TRIES} times for booking ${b.code}. If no collector is with you, please contact support.`, link: `/booking/${b.id}` }))
  throw locked
}
export const renewVisitCode = (bookingId: string) =>
  runTx(async (tx, after) => {
    const b = must(await tx.booking.findFirst({ where: { id: bookingId, status: { in: ['CONFIRMED', 'COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE', 'COLLECTOR_ARRIVED'] } } }), 'Open booking')
    await tx.booking.update({ where: { id: b.id }, data: { collectionCode: randomDigits(4), collectionAttempts: 0 } })
    await notify(tx, after, b.userId, { type: 'BOOKING', title: 'You have a new visit code', body: `Open booking ${b.code} to see it. Share it only with the collector at your door.`, link: `/booking/${b.id}` })
  })

export const collectSamples = async (
  bookingId: string, collectorId: string, actorId: string,
  input: { code: string; samples: { sampleId: string; barcode: string }[]; cashReceived: boolean; boxId: string; boxTempC: number },
) => {
  await checkVisitCode(bookingId, input.code)
  return runTx(async (tx, after) => {
    await lockBooking(tx, bookingId)
    const b = must(await tx.booking.findUnique({ where: { id: bookingId }, include: { samples: { where: { status: 'PENDING' } } } }), 'Booking')
    const missing = b.samples.filter((s) => !input.samples.some((i) => i.sampleId === s.id))
    if (missing.length) throw badRequest(`Scan a barcode for every sample (${missing.map((m) => m.sampleType).join(', ')})`, 'SAMPLES_MISSING')
    if (new Set(input.samples.map((s) => s.barcode)).size !== input.samples.length) throw badRequest('Two samples share a barcode', 'BARCODE_DUPLICATE')
    const due = b.paymentMethod === 'CASH' && b.paymentStatus === 'PENDING'
    if (due && !input.cashReceived) throw badRequest(`Collect ${formatMoney(b.total)} in cash first`, 'CASH_DUE')
    const now = new Date()
    for (const s of b.samples)
      await tx.sample.update({ where: { id: s.id }, data: { barcode: input.samples.find((i) => i.sampleId === s.id)!.barcode, status: 'COLLECTED', collectedAt: now, rejectionReason: null } })
    if (due) {
      await tx.payment.create({ data: { userId: b.userId, bookingId: b.id, provider: 'CASH', amount: b.total, status: 'PAID', paidAt: now } })
      await tx.booking.update({ where: { id: b.id }, data: { paymentStatus: 'PAID' } })
    }
    await tx.booking.update({ where: { id: b.id }, data: { boxId: input.boxId, boxTempCollected: input.boxTempC, boxTempReceived: null, boxNote: null } })
    await transition(tx, after, b.id, 'SAMPLE_COLLECTED', { actorId })
    await tx.collectorAssignment.updateMany({ where: { bookingId, collectorId, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'COMPLETED', endedAt: now } })
  })
}

/** The laboratory reads the box again. Outside the range, someone must say why the samples are still fit to test. */
export const receiveSamples = (bookingId: string, actorId: string, input: { boxTempC: number; note?: string }) =>
  runTx(async (tx, after) => {
    await lockBooking(tx, bookingId)
    if (!coldBoxOk(input.boxTempC) && !input.note) throw badRequest('The box is outside the safe range. Write what you decided about the samples. You can reject them after receiving.', 'TEMP_NOTE_NEEDED')
    await transition(tx, after, bookingId, 'SAMPLE_RECEIVED', { actorId })
    await tx.booking.update({ where: { id: bookingId }, data: { boxTempReceived: input.boxTempC, boxNote: input.note } })
    await tx.sample.updateMany({ where: { bookingId, status: 'COLLECTED' }, data: { status: 'RECEIVED', receivedAt: new Date() } })
  })

/** Rewards both sides of a referral once the friend's first report is out. */
export const rewardReferral = async (tx: Tx, after: After, userId: string) => {
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { referredById: true } })
  if (!user.referredById || (await tx.booking.count({ where: { userId, status: 'REPORT_READY' } })) !== 1) return
  await tx.coupon.create({
    data: {
      code: `THANKS${readableCode(6)}`, title: 'Referral reward', description: 'Your friend completed their first test.', type: 'FLAT', value: 20000, minOrder: 49900,
      startsAt: new Date(), endsAt: new Date(Date.now() + 90 * 86400_000), usageLimit: 1, userId: user.referredById,
    },
  })
  await notify(tx, after, user.referredById, { type: 'OFFER', title: 'You earned ₹200 off', body: 'A friend you invited completed their first test.', link: '/offers' })
}
