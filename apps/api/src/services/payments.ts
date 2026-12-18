import { formatMoney } from '@glocal-health/shared'
import { AppError, badRequest, conflict, db, demoMode, env, must, randomToken, readableCode, signLink, type Tx } from '../core'
import { razorpay, razorpayOn } from '../integrations'
import { enqueue, notify, runTx } from './notify'
import { confirmBooking } from './bookings'

/** A booking that was paid stays paid, even after part of the money went back. */
const PAID_ONCE = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']
export type PaymentFor = { bookingId: string } | { consultationId: string } | { subscriptionId: string }

/**
 * Creates (or reuses) the payment for an unpaid order and returns a hosted
 * checkout link. The amount always comes from the database, never the client.
 * A `shared` link is for someone else to pay, so it never shows the customer's contact details.
 */
export const startPayment = async (userId: string, target: PaymentFor, shared = false) => {
  const order = await db.$transaction(async (tx) => {
    if ('bookingId' in target) {
      const b = must(await tx.booking.findFirst({ where: { id: target.bookingId, userId } }), 'Booking')
      if (PAID_ONCE.includes(b.paymentStatus)) throw conflict('This booking is already paid', 'ALREADY_PAID')
      if (b.status === 'CANCELLED') throw conflict('This booking was cancelled', 'CANCELLED')
      return { amount: b.total, receipt: b.code }
    }
    if ('consultationId' in target) {
      const c = must(await tx.consultation.findFirst({ where: { id: target.consultationId, userId } }), 'Appointment')
      if (c.status !== 'PENDING_PAYMENT') throw conflict('This appointment is not waiting for payment', 'NOT_PAYABLE')
      return { amount: c.fee, receipt: c.code }
    }
    const s = must(await tx.subscription.findFirst({ where: { id: target.subscriptionId, userId }, include: { plan: true } }), 'Subscription')
    if (s.status !== 'PENDING_PAYMENT') throw conflict('This plan is not waiting for payment', 'NOT_PAYABLE')
    return { amount: s.plan.price, receipt: `SUB-${s.id.slice(0, 8)}` }
  })

  const live = razorpayOn()
  if (!live && !demoMode) throw new AppError(503, 'PAYMENTS_UNAVAILABLE', 'Online payment is not available right now. Choose cash on collection.')
  const provider = live ? ('RAZORPAY' as const) : ('SANDBOX' as const)

  let payment = await db.payment.findFirst({ where: { ...target, provider, status: { in: ['PENDING', 'FAILED'] }, amount: order.amount }, orderBy: { createdAt: 'desc' } })
  if (!payment) {
    const providerOrderId = live ? (await razorpay.createOrder(order.amount, order.receipt)).id : `sandbox_${randomToken(12)}`
    payment = await db.payment.create({ data: { userId, ...target, provider, amount: order.amount, providerOrderId } })
  }
  return {
    paymentId: payment.id,
    amount: payment.amount,
    sandbox: provider === 'SANDBOX',
    checkoutUrl: `${env.PUBLIC_API_URL}/pay/${signLink({ kind: 'pay', paymentId: payment.id, payer: shared ? 'other' : 'self' }, 30 * 60)}`,
  }
}

/** Idempotent: checkout callback and webhook can both arrive, in any order. */
export const markPaid = (paymentId: string, providerPaymentId: string) =>
  runTx(async (tx, after) => {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ['PENDING', 'FAILED'] } },
      data: { status: 'PAID', providerPaymentId, paidAt: new Date(), failureReason: null },
    })
    if (!count) return
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } })

    if (p.bookingId) {
      const b = await tx.booking.findUniqueOrThrow({ where: { id: p.bookingId } })
      if (b.status === 'CANCELLED' || PAID_ONCE.includes(b.paymentStatus)) {
        // Paid after the hold expired, or paid twice: give the money back.
        await queueRefund(tx, p.id, p.amount, 'Payment arrived after the booking was closed')
        return
      }
      await tx.booking.update({ where: { id: b.id }, data: { paymentStatus: 'PAID', holdExpiresAt: null } })
      // Someone was taken off the booking while this payment was open.
      if (p.amount > b.total) await queueRefund(tx, p.id, p.amount - b.total, 'The booking became cheaper before it was paid')
      if (b.status === 'PENDING_PAYMENT') await confirmBooking(tx, after, b.id)
      await notify(tx, after, p.userId, { type: 'PAYMENT', title: 'Payment received', body: `${formatMoney(p.amount)} received for booking ${b.code}.`, link: `/booking/${b.id}` })
    } else if (p.consultationId) {
      const { count: ok } = await tx.consultation.updateMany({
        where: { id: p.consultationId, status: 'PENDING_PAYMENT' },
        data: { status: 'SCHEDULED', paymentStatus: 'PAID', holdExpiresAt: null },
      })
      if (!ok) return queueRefund(tx, p.id, p.amount, 'Payment arrived after the appointment was released')
      await consultationScheduled(tx, after, p.consultationId)
    } else if (p.subscriptionId) {
      const s = await tx.subscription.findUniqueOrThrow({ where: { id: p.subscriptionId }, include: { plan: true } })
      if (s.status !== 'PENDING_PAYMENT') {
        await queueRefund(tx, p.id, p.amount, 'This plan was already paid for')
        return
      }
      const current = await tx.subscription.findFirst({ where: { userId: p.userId, status: 'ACTIVE', endsAt: { gt: new Date() } }, orderBy: { endsAt: 'desc' } })
      const startsAt = current?.endsAt ?? new Date() // Renewals extend the current term.
      const endsAt = new Date(startsAt)
      endsAt.setUTCMonth(endsAt.getUTCMonth() + s.plan.months)
      await tx.subscription.update({ where: { id: s.id }, data: { status: 'ACTIVE', startsAt, endsAt } })
      await notify(tx, after, p.userId, { type: 'SUBSCRIPTION', title: `${s.plan.name} is active`, body: `You now save ${s.plan.discountPercent}% on every test.`, link: '/plans' })
      await enqueue(tx, 'subscription-reminder', { subscriptionId: s.id }, { runAt: new Date(endsAt.getTime() - 7 * 86400_000), dedupeKey: `sub-remind:${s.id}` })
    }
  })

export const consultationScheduled = async (tx: Tx, after: (f: () => unknown) => void, id: string) => {
  const c = await tx.consultation.findUniqueOrThrow({ where: { id }, include: { doctor: true } })
  await notify(tx, after, c.userId, { type: 'CONSULTATION', title: 'Appointment confirmed', body: `Your appointment with ${c.doctor.name} is booked.`, link: `/consultation/${c.id}` })
  await enqueue(tx, 'consultation-reminder', { consultationId: c.id }, { runAt: new Date(c.startAt.getTime() - 30 * 60_000), dedupeKey: `consult-remind:${c.id}:${c.startAt.getTime()}` })
}

export const markFailed = async (paymentId: string, reason: string) =>
  runTx(async (tx, after) => {
    const { count } = await tx.payment.updateMany({ where: { id: paymentId, status: 'PENDING' }, data: { status: 'FAILED', failureReason: reason.slice(0, 300) } })
    if (!count) return
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } })
    await notify(tx, after, p.userId, { type: 'PAYMENT', title: 'Payment did not go through', body: 'No money was taken. You can try again from the order.', link: p.bookingId ? `/booking/${p.bookingId}` : undefined })
  })

/** Reserves the amount first, so two refunds can never exceed what was paid. */
export const queueRefund = async (tx: Tx, paymentId: string, amount: number, reason: string, createdById?: string) => {
  if (amount <= 0) return
  const p = must(await tx.payment.findUnique({ where: { id: paymentId } }), 'Payment')
  const { count } = await tx.payment.updateMany({
    where: { id: paymentId, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] }, refundedAmount: { lte: p.amount - amount } },
    data: { refundedAmount: { increment: amount } },
  })
  if (!count) throw badRequest(`At most ${formatMoney(p.amount - p.refundedAmount)} can be refunded`, 'REFUND_TOO_LARGE')
  const r = await tx.refund.create({ data: { paymentId, amount, reason, createdById } })
  await enqueue(tx, 'refund', { refundId: r.id }, { dedupeKey: `refund:${r.id}` })
  return r
}

/** If an earlier try reached Razorpay but was not saved here, finds that refund instead of paying twice. */
const refundOnce = async (paymentId: string, amount: number, refundId: string) =>
  ((await razorpay.refunds(paymentId)).items.find((x) => x.receipt === refundId) ?? (await razorpay.refund(paymentId, amount, refundId))).id

/** Job handler. Razorpay receives our refund id as the receipt. */
export const processRefund = async (refundId: string) => {
  const r = await db.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: true } })
  if (r.status === 'PROCESSED') return
  const { provider, providerPaymentId } = r.payment
  let ref: string
  if (provider === 'RAZORPAY') ref = await refundOnce(must(providerPaymentId, 'Provider payment'), r.amount, r.id)
  else ref = provider === 'SANDBOX' ? `sandbox_refund_${readableCode(8)}` : `cash_${readableCode(8)}`
  await runTx(async (tx, after) => {
    await tx.refund.update({ where: { id: r.id }, data: { status: 'PROCESSED', providerRefundId: ref, failureReason: null } })
    const p = await tx.payment.findUniqueOrThrow({ where: { id: r.paymentId } })
    const status = p.refundedAmount >= p.amount ? ('REFUNDED' as const) : ('PARTIALLY_REFUNDED' as const)
    await tx.payment.update({ where: { id: p.id }, data: { status } })
    if (p.bookingId) await tx.booking.update({ where: { id: p.bookingId }, data: { paymentStatus: status } })
    if (p.consultationId) await tx.consultation.update({ where: { id: p.consultationId }, data: { paymentStatus: status } })
    await notify(tx, after, p.userId, { type: 'PAYMENT', title: 'Refund started', body: `${formatMoney(r.amount)} is on its way back to you.`, link: p.bookingId ? `/booking/${p.bookingId}` : undefined })
  })
}
