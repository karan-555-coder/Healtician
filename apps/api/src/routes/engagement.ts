import { Router } from 'express'
import { z } from 'zod'
import { chatSchema, messageSchema, reminderSchema, ticketSchema } from '@glocal-health/shared'
import { limiter, memberAccess } from '../auth'
import { conflict, db, h, id, must, page, readableCode, type Prisma } from '../core'
import { aiOn, chat } from '../services/ai'
import { realtime } from '../services/notify'
import { startPayment } from '../services/payments'
import { articleCard } from './catalog'

const me = (req: Express.Request) => req.user!.id

// ───────────── Notifications & reminders ─────────────

export const notificationRoutes = Router()
notificationRoutes.get('/', h(async (req) => {
  const { page: p, limit } = page(req)
  const where = { userId: me(req) }
  const [items, total] = await Promise.all([db.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (p - 1) * limit, take: limit }), db.notification.count({ where })])
  return { items, total, page: p, hasMore: p * limit < total }
}))
notificationRoutes.post('/read', h(async (req) => {
  const { ids } = z.object({ ids: z.array(z.uuid()).max(100).optional() }).parse(req.body ?? {})
  await db.notification.updateMany({ where: { userId: me(req), readAt: null, ...(ids && { id: { in: ids } }) }, data: { readAt: new Date() } })
}))

export const reminderRoutes = Router()
reminderRoutes.get('/', h((req) => db.reminder.findMany({ where: { userId: me(req) }, orderBy: { minuteOfDay: 'asc' } })))
reminderRoutes.post('/', h(async (req) => {
  if ((await db.reminder.count({ where: { userId: me(req) } })) >= 30) throw conflict('You can keep up to 30 reminders')
  return db.reminder.create({ data: { ...reminderSchema.parse(req.body), userId: me(req) } })
}))
const myReminder = async (userId: string, rid: string) => must(await db.reminder.findFirst({ where: { id: rid, userId } }), 'Reminder')
reminderRoutes.put('/:id', h(async (req) => db.reminder.update({ where: { id: (await myReminder(me(req), id(req))).id }, data: { ...reminderSchema.parse(req.body), lastSentOn: null } })))
reminderRoutes.delete('/:id', h(async (req) => { await db.reminder.delete({ where: { id: (await myReminder(me(req), id(req))).id } }) }))

// ───────────── Support ─────────────

export const ticketRoutes = Router()
ticketRoutes.get('/', h((req) => db.supportTicket.findMany({ where: { userId: me(req) }, orderBy: { updatedAt: 'desc' }, include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } } })))
ticketRoutes.post('/', limiter('ticket', 3600_000, 10, true), h(async (req, res) => {
  const { message, ...v } = ticketSchema.parse(req.body)
  if (v.bookingId) must(await db.booking.findFirst({ where: { id: v.bookingId, userId: me(req) } }), 'Booking')
  const t = await db.supportTicket.create({ data: { ...v, code: `TK${readableCode(6)}`, userId: me(req), messages: { create: { authorId: me(req), body: message } } } })
  realtime.emit('ops', 'ticket', { id: t.id })
  res.status(201)
  return t
}))
ticketRoutes.get('/:id', h(async (req) => must(await db.supportTicket.findFirst({ where: { id: id(req), userId: me(req) }, include: { messages: { orderBy: { createdAt: 'asc' }, omit: { authorId: true } } } }), 'Ticket')))
ticketRoutes.post('/:id/messages', h(async (req) => {
  const t = must(await db.supportTicket.findFirst({ where: { id: id(req), userId: me(req) } }), 'Ticket')
  const { message } = messageSchema.parse(req.body)
  await db.$transaction(async (tx) => {
    await tx.ticketMessage.create({ data: { ticketId: t.id, authorId: me(req), body: message } })
    await tx.supportTicket.update({ where: { id: t.id }, data: { status: t.status === 'RESOLVED' ? 'OPEN' : t.status } })
  })
  realtime.emit('ops', 'ticket', { id: t.id })
}))

// ───────────── Article activity ─────────────

export const readingRoutes = Router()
readingRoutes.get('/', h(async (req) => {
  const published = { article: { status: 'PUBLISHED' as const } }
  const [bookmarks, history] = await Promise.all([
    db.articleBookmark.findMany({ where: { userId: me(req), ...published }, orderBy: { createdAt: 'desc' }, include: { article: { select: articleCard } } }),
    db.articleRead.findMany({ where: { userId: me(req), ...published }, orderBy: { readAt: 'desc' }, take: 30, include: { article: { select: articleCard } } }),
  ])
  return { bookmarks: bookmarks.map((b) => b.article), history: history.map((r) => ({ ...r.article, readAt: r.readAt })) }
}))
const key = (req: Parameters<typeof id>[0]) => ({ userId: me(req), articleId: id(req) })
readingRoutes.put('/:id/bookmark', h(async (req) => { await db.articleBookmark.upsert({ where: { userId_articleId: key(req) }, create: key(req), update: {} }) }))
readingRoutes.delete('/:id/bookmark', h(async (req) => { await db.articleBookmark.deleteMany({ where: key(req) }) }))
readingRoutes.put('/:id/read', h(async (req) => { await db.articleRead.upsert({ where: { userId_articleId: key(req) }, create: key(req), update: { readAt: new Date() } }) }))

// ───────────── Subscriptions & referrals ─────────────

export const subscriptionRoutes = Router()
subscriptionRoutes.get('/', h((req) => db.subscription.findMany({ where: { userId: me(req), status: { not: 'PENDING_PAYMENT' } }, include: { plan: true }, orderBy: { createdAt: 'desc' } })))
subscriptionRoutes.post('/', h(async (req) => {
  const { planId } = z.object({ planId: z.uuid() }).parse(req.body)
  const plan = must(await db.subscriptionPlan.findFirst({ where: { id: planId, active: true } }), 'Plan')
  const s = (await db.subscription.findFirst({ where: { userId: me(req), planId, status: 'PENDING_PAYMENT' } })) ?? (await db.subscription.create({ data: { userId: me(req), planId: plan.id, status: 'PENDING_PAYMENT' } }))
  return startPayment(me(req), { subscriptionId: s.id })
}))
subscriptionRoutes.get('/referrals', h(async (req) => {
  const u = await db.user.findUniqueOrThrow({ where: { id: me(req) }, select: { referralCode: true, referrals: { select: { createdAt: true, profile: { select: { fullName: true } }, bookings: { where: { status: 'REPORT_READY' }, take: 1, select: { id: true } } } } } })
  return { code: u.referralCode, reward: 20000, friends: u.referrals.map((r) => ({ name: r.profile?.fullName.split(' ')[0] ?? 'Friend', joinedAt: r.createdAt, rewarded: r.bookings.length > 0 })) }
}))

/** Lets the app poll after the hosted checkout closes. */
export const paymentStatusRoutes = Router()
paymentStatusRoutes.get('/', h((req) => db.payment.findMany({ where: { userId: me(req), status: { not: 'PENDING' } }, orderBy: { createdAt: 'desc' }, take: 100, include: { refunds: true, booking: { select: { code: true } }, consultation: { select: { code: true } }, subscription: { select: { plan: { select: { name: true } } } } } })))
paymentStatusRoutes.get('/:id', h(async (req) => must(await db.payment.findFirst({ where: { id: id(req), userId: me(req) }, select: { id: true, status: true, failureReason: true, bookingId: true, consultationId: true, subscriptionId: true, provider: true, amount: true } }), 'Payment')))

// ───────────── Wellio ─────────────

export const wellioRoutes = Router()
wellioRoutes.get('/', h(async (req) => ({
  engine: aiOn() ? 'ai' : 'rules',
  suggestions: ['What does a thyroid test check?', 'Do I need to fast for a lipid profile?', 'Explain my latest report', 'Where is my booking?'],
  conversations: await db.chatbotConversation.findMany({ where: { userId: me(req) }, orderBy: { updatedAt: 'desc' }, take: 50, select: { id: true, title: true, updatedAt: true, member: { select: { fullName: true } } } }),
})))
wellioRoutes.get('/:id', h(async (req) => must(await db.chatbotConversation.findFirst({ where: { id: id(req), userId: me(req) }, include: { messages: { orderBy: { createdAt: 'asc' } } } }), 'Chat')))
wellioRoutes.delete('/:id', h(async (req) => { await db.chatbotConversation.deleteMany({ where: { id: id(req), userId: me(req) } }) }))
wellioRoutes.post('/', limiter('chat', 60_000, 15, true), h(async (req) => {
  const v = chatSchema.parse(req.body)
  let convo = v.conversationId ? must(await db.chatbotConversation.findFirst({ where: { id: v.conversationId, userId: me(req) } }), 'Chat') : null
  const memberId = convo?.memberId ?? v.memberId
  const member = memberId ? await memberAccess(me(req), memberId, 'reports') : null
  convo ??= await db.chatbotConversation.create({ data: { userId: me(req), memberId: member?.id, title: v.message.slice(0, 60) } })
  const history = (await db.chatbotMessage.findMany({ where: { conversationId: convo.id }, orderBy: { createdAt: 'desc' }, take: 20 })).reverse()
  while (history[0]?.role === 'ASSISTANT') history.shift()
  await db.chatbotMessage.create({ data: { conversationId: convo.id, role: 'USER', content: v.message } })
  const reply = await chat({ userId: me(req), member, history, message: v.message })
  const saved = await db.chatbotMessage.create({ data: { conversationId: convo.id, role: 'ASSISTANT', content: reply.content, actions: reply.actions as unknown as Prisma.InputJsonValue, engine: reply.engine } })
  await db.chatbotConversation.update({ where: { id: convo.id }, data: { updatedAt: new Date() } })
  return { conversationId: convo.id, message: saved }
}))
