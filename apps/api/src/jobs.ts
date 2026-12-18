import { BRAND, FREE_CALL_DAYS, istDateKey } from '@glocal-health/shared'
import { alert, db, log } from './core'
import { createMissing } from './database'
import { accessibleMemberIds, revokeSessions } from './auth'
import { sendEmail, sendPush } from './integrations'
import { autoAssign, cancelBooking, ensureSlots } from './services/bookings'
import { notify, realtime, runTx } from './services/notify'
import { processRefund } from './services/payments'
import { emailReport, purgeFiles } from './services/reports'

const timeIst = (d: Date) => d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })

/** Every handler is safe to run twice. */
const handlers: Record<string, (p: any) => Promise<unknown>> = {
  push: async (p) => {
    const user = await db.user.findUnique({ where: { id: p.userId }, include: { pushTokens: true, profile: true } })
    if (!user?.pushTokens.length || !user.profile?.pushEnabled) return
    const gone = await sendPush(user.pushTokens.map((t) => t.token), p)
    if (gone.length) await db.pushToken.deleteMany({ where: { token: { in: gone } } })
  },
  'assign-collector': (p) => autoAssign(p.bookingId),
  'expire-hold': (p) => cancelBooking(p.bookingId, 'Payment was not completed in time', { holdOnly: true }),
  refund: (p) => processRefund(p.refundId),
  'booking-reminder': async (p) => {
    const b = await db.booking.findUnique({ where: { id: p.bookingId }, include: { items: { where: { cancelledAt: null }, include: { test: true, package: true } } } })
    if (!b || !['CONFIRMED', 'COLLECTOR_ASSIGNED'].includes(b.status) || b.scheduledStart < new Date()) return
    const fast = Math.max(0, ...b.items.map((i) => i.test?.fastingHours ?? i.package?.fastingHours ?? 0))
    await runTx((tx, after) => notify(tx, after, b.userId, { type: 'REMINDER', title: `Appointment at ${timeIst(b.scheduledStart)}`, body: fast ? `Please fast for ${fast} hours before it. Plain water is fine.` : 'No fasting is needed.', link: `/booking/${b.id}` }))
  },
  /** On the day: who is coming and how to reach them. */
  'visit-notice': async (p) => {
    const b = await db.booking.findUnique({ where: { id: p.bookingId }, include: { assignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, include: { collector: { include: { user: { include: { profile: true } } } } } } } })
    if (!b || !['CONFIRMED', 'COLLECTOR_ASSIGNED'].includes(b.status) || b.scheduledStart.getTime() !== p.start || b.scheduledStart < new Date()) return
    const c = b.assignments[0]?.collector.user
    const when = `between ${timeIst(b.scheduledStart)} and ${timeIst(b.scheduledEnd)}`
    await runTx((tx, after) => notify(tx, after, b.userId, {
      type: 'REMINDER', title: c ? `${c.profile?.fullName ?? 'Your collector'} will collect your sample` : 'Your sample collection is coming up',
      body: c ? `Expect them ${when}.${c.phone ? ` Their number is ${c.phone}.` : ''}` : `We will come ${when}. We will tell you who is coming.`, link: `/booking/${b.id}`,
    }))
  },
  'report-late': async (p) => {
    const b = await db.booking.findUnique({ where: { id: p.bookingId } })
    if (!b || b.reportDueAt?.getTime() !== p.due || !['SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'CHECKED_IN', 'TESTING'].includes(b.status)) return
    realtime.emit('ops', 'booking:late', { bookingId: b.id, code: b.code })
    await runTx((tx, after) => notify(tx, after, b.userId, { type: 'REPORT', title: 'Your report needs more time', body: `The report for ${b.code} is later than we planned. We will tell you as soon as it is ready.`, link: `/booking/${b.id}` }))
  },
  /** Emails the report to the person who booked. Someone who may book for a relative but not see their results only hears that it is ready. */
  'report-email': async (p) => {
    const r = await db.labReport.findUnique({ where: { id: p.reportId }, include: { booking: { include: { user: true } } } })
    const u = r?.booking?.user
    if (!r || !u?.email || !u.emailVerifiedAt || u.status !== 'ACTIVE') return
    if ((await accessibleMemberIds(u.id, 'reports')).includes(r.memberId)) return emailReport(r.id, u.email, `A free call with a doctor or dietitian is included. Book it in the app within ${FREE_CALL_DAYS} days.`)
    await sendEmail(u.email, `Your ${BRAND.name} report is ready`, `Your report ${r.code} is ready. Open the ${BRAND.name} app to read it and to download the PDF.\n\nA free call with a doctor or dietitian is included. Book it in the app within ${FREE_CALL_DAYS} days.\n\nFor your privacy, this email does not contain any results.`)
  },
  'retest-reminder': async (p) => {
    const b = await db.booking.findUnique({ where: { id: p.bookingId }, include: { user: { include: { profile: true } } } })
    if (!b || b.user.status !== 'ACTIVE' || !b.user.profile?.healthTipsEnabled) return
    await runTx((tx, after) => notify(tx, after, b.userId, { type: 'REMINDER', title: 'Six months since your last test', body: 'Ask your doctor if it is time to test again. You can order the same tests from this booking.', link: `/booking/${b.id}` }))
  },
  'consultation-reminder': async (p) => {
    const c = await db.consultation.findUnique({ where: { id: p.consultationId }, include: { doctor: true } })
    if (!c || c.status !== 'SCHEDULED' || c.startAt < new Date()) return
    await runTx((tx, after) => notify(tx, after, c.userId, { type: 'REMINDER', title: 'Your appointment is coming up', body: `${c.doctor.name} at ${timeIst(c.startAt)}.`, link: `/consultation/${c.id}` }))
  },
  'subscription-reminder': async (p) => {
    const s = await db.subscription.findUnique({ where: { id: p.subscriptionId }, include: { plan: true } })
    if (s?.status !== 'ACTIVE') return
    await runTx((tx, after) => notify(tx, after, s.userId, { type: 'SUBSCRIPTION', title: `${s.plan.name} ends in a week`, body: 'Renew to keep your member discount.', link: '/plans' }))
  },
  broadcast: async (p) => {
    const now = new Date()
    const users = await db.user.findMany({
      where: {
        status: 'ACTIVE', role: { key: 'CUSTOMER' }, profile: { healthTipsEnabled: true },
        ...(p.audience === 'SUBSCRIBERS' && { subscriptions: { some: { status: 'ACTIVE', endsAt: { gt: now } } } }),
      },
      select: { id: true, consents: { where: { purpose: 'MARKETING' }, orderBy: { createdAt: 'desc' }, take: 1 } },
    })
    // Promotional messages go only to people whose latest choice is yes.
    const ids = users.filter((u) => u.consents[0]?.granted).map((u) => u.id)
    for (const userId of ids) {
      const key = `broadcast:${p.broadcastId}:${userId}`
      await runTx(async (tx, after) => {
        const fresh = await createMissing(tx, 'job', [{ type: 'noop', payload: {}, status: 'DONE', dedupeKey: key }], { dedupeKey: key }, (j) => j.dedupeKey)
        if (fresh) await notify(tx, after, userId, { type: 'OFFER', title: p.title, body: p.body, link: p.link })
      })
    }
  },
  'delete-account': (p) => deleteAccount(p.requestId),
  noop: async () => {},
}

/**
 * Erases a person's data. Booking and payment rows stay, without any personal
 * details, because tax law requires financial records to be kept.
 */
export const deleteAccount = async (requestId: string) => {
  const r = await db.dataRequest.findUnique({ where: { id: requestId } })
  if (!r || r.status !== 'PENDING') return
  // Thrown, not skipped: the job must run again if this server's clock is behind the database's.
  if (r.scheduledFor > new Date()) throw new Error('deletion is not due yet')
  const { userId } = r
  const members = (await db.familyMember.findMany({ where: { ownerId: userId }, select: { id: true } })).map((m) => m.id)
  const byMember = { memberId: { in: members } }
  const reports = await db.labReport.findMany({ where: byMember, select: { fileKey: true } })
  const scripts = await db.prescription.findMany({ where: { OR: [{ userId }, byMember] }, select: { fileKey: true } })
  await purgeFiles([...reports, ...scripts].map((f) => f.fileKey))
  await revokeSessions({ userId })
  await db.$transaction(async (tx) => {
    await tx.labReport.deleteMany({ where: byMember })
    await tx.healthMetric.deleteMany({ where: byMember })
    await tx.healthGoal.deleteMany({ where: byMember })
    await tx.dailyActivity.deleteMany({ where: byMember })
    await tx.lifestyleLog.deleteMany({ where: byMember })
    await tx.healthScore.deleteMany({ where: byMember })
    await tx.dietPlan.deleteMany({ where: byMember })
    await tx.familyAccessGrant.deleteMany({ where: { OR: [byMember, { granteeId: userId }] } })
    await tx.chatbotConversation.deleteMany({ where: { OR: [{ userId }, byMember] } })
    await tx.booking.updateMany({ where: { userId }, data: { prescriptionId: null, addressId: null, addressSnapshot: {}, destLat: null, destLng: null, notes: null, ratingComment: null, cancelReason: null } })
    await tx.bookingStatusHistory.updateMany({ where: { booking: { userId } }, data: { note: null } })
    await tx.session.deleteMany({ where: { userId } })
    await tx.collectorLocation.deleteMany({ where: { booking: { userId } } })
    await tx.prescription.deleteMany({ where: { OR: [{ userId }, byMember] } })
    await tx.consultation.updateMany({ where: { OR: [{ userId }, byMember] }, data: { reason: '[erased]', doctorNotes: null, cancelReason: null } })
    await tx.address.deleteMany({ where: { userId } })
    await tx.notification.deleteMany({ where: { userId } })
    await tx.reminder.deleteMany({ where: { userId } })
    await tx.pushToken.deleteMany({ where: { userId } })
    await tx.supportTicket.deleteMany({ where: { userId } })
    await tx.articleRead.deleteMany({ where: { userId } })
    await tx.articleBookmark.deleteMany({ where: { userId } })
    await tx.familyMember.updateMany({ where: { ownerId: userId }, data: { fullName: 'Erased', dateOfBirth: new Date('1900-01-01'), bloodGroup: null, heightCm: null, conditions: [], allergies: [], deletedAt: new Date() } })
    await tx.userProfile.deleteMany({ where: { userId } })
    await tx.user.update({ where: { id: userId }, data: { phone: null, email: null, passwordHash: null, status: 'DELETED', deletedAt: new Date() } })
    await tx.dataRequest.update({ where: { id: requestId }, data: { status: 'COMPLETED', completedAt: new Date() } })
    await tx.auditLog.create({ data: { action: 'account.erased', entity: 'user', entityId: userId } })
  })
}

// ───────────── Worker ─────────────

/** One atomic step, so any number of API instances can share the queue. */
const claim = async () => {
  const { value } = (await db.$runCommandRaw({
    findAndModify: 'jobs', query: { status: 'QUEUED', runAt: { $lte: { $date: new Date().toISOString() } } }, sort: { runAt: 1 },
    update: { $set: { status: 'RUNNING' }, $currentDate: { lockedAt: true }, $inc: { attempts: 1 } }, fields: { _id: 1 },
  })) as { value: { _id: string } | null }
  return value && db.job.findUnique({ where: { id: value._id } })
}

export const runDueJobs = async (max = 100) => {
  let done = 0
  for (; done < max; done++) {
    const job = await claim()
    if (!job) break
    try {
      const fn = handlers[job.type]
      if (!fn) throw new Error(`no handler for ${job.type}`)
      await fn(job.payload)
      await db.job.update({ where: { id: job.id }, data: { status: 'DONE', lastError: null } })
    } catch (err) {
      const dead = job.attempts >= job.maxAttempts
      if (dead) alert('Job failed for good', job.type)
      log.error({ err, job: job.type, id: job.id, dead }, 'job failed')
      await db.job.update({ where: { id: job.id }, data: { status: dead ? 'FAILED' : 'QUEUED', lastError: String(err).slice(0, 500), runAt: new Date(Date.now() + 2 ** job.attempts * 15_000) } })
      if (dead && job.type === 'refund') await db.refund.update({ where: { id: (job.payload as any).refundId }, data: { status: 'FAILED', failureReason: String(err).slice(0, 300) } })
    }
  }
  return done
}

export const sendDueReminders = async (now = new Date()) => {
  const local = new Date(now.getTime() + 5.5 * 3600_000)
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes()
  const today = new Date(istDateKey(now))
  const due = await db.reminder.findMany({
    // A 30-minute window means a short outage does not lose a reminder.
    where: { active: true, weekdays: { has: local.getUTCDay() }, minuteOfDay: { lte: minute, gt: minute - 30 }, OR: [{ lastSentOn: null }, { lastSentOn: { lt: today } }] },
    take: 500,
  })
  for (const r of due)
    await runTx(async (tx, after) => {
      const { count } = await tx.reminder.updateMany({ where: { id: r.id, OR: [{ lastSentOn: null }, { lastSentOn: { lt: today } }] }, data: { lastSentOn: today } })
      if (count) await notify(tx, after, r.userId, { type: 'REMINDER', title: r.title, body: 'Your health reminder', link: '/reminders' })
    })
}

const housekeeping = async () => {
  const ago = (days: number) => new Date(Date.now() - days * 86400_000)
  await ensureSlots()
  await db.subscription.updateMany({ where: { status: 'ACTIVE', endsAt: { lt: new Date() } }, data: { status: 'EXPIRED' } })
  await db.consultation.updateMany({ where: { status: 'PENDING_PAYMENT', holdExpiresAt: { lt: new Date() } }, data: { status: 'CANCELLED', cancelReason: 'Payment was not completed in time' } })
  // A worker that died mid-job leaves it RUNNING; hand it back.
  await db.job.updateMany({ where: { status: 'RUNNING', lockedAt: { lt: new Date(Date.now() - 10 * 60_000) } }, data: { status: 'QUEUED' } })
  // Retention: precise location and one-time codes are not kept longer than needed.
  await db.collectorLocation.deleteMany({ where: { recordedAt: { lt: ago(7) } } })
  await db.otpChallenge.deleteMany({ where: { createdAt: { lt: ago(2) } } })
  await db.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: ago(30) } }] } })
  await db.job.deleteMany({ where: { status: 'DONE', createdAt: { lt: ago(14) }, type: { not: 'noop' } } })
}

export const startJobs = () => {
  const every = (ms: number, name: string, fn: () => Promise<unknown>) => {
    let busy = false
    const run = async () => {
      if (busy) return
      busy = true
      try { await fn() } catch (err) { log.error({ err }, `${name} failed`) } finally { busy = false }
    }
    void run()
    return setInterval(run, ms)
  }
  const timers = [every(1500, 'queue', runDueJobs), every(60_000, 'reminders', sendDueReminders), every(5 * 60_000, 'housekeeping', housekeeping)]
  return () => timers.forEach(clearInterval)
}
