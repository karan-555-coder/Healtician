import PDFDocument from 'pdfkit'
import { BRAND, DEMO_DATA_LABEL, FLAG_LABELS, MEDICAL_DISCLAIMER, ageFrom, flagFor, rangeText } from '@glocal-health/shared'
import { AppError, badRequest, conflict, db, demoMode, env, must, readableCode, sha256, type Tx } from '../core'
import type { Gender, ReferenceRange } from '../generated/prisma/client'
import { sendEmail } from '../integrations'
import { storage } from '../storage'
import { lockBooking, rewardReferral, transition } from './bookings'
import { enqueue, notify, realtime, runTx } from './notify'

/** Sex-specific ranges win over general ones. */
export const pickRange = (ranges: Pick<ReferenceRange, 'gender' | 'ageMin' | 'ageMax' | 'low' | 'high'>[], gender: Gender, age: number) => {
  const fit = ranges.filter((r) => age >= r.ageMin && age <= r.ageMax)
  return fit.find((r) => r.gender === gender) ?? fit.find((r) => r.gender === null) ?? null
}

/** One draft per person, prefilled with every parameter they booked and the ranges that apply to them. */
export const createDrafts = async (tx: Tx, bookingId: string) => {
  const params = { include: { parameter: { include: { referenceRanges: true } } } }
  const b = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    include: { items: { where: { cancelledAt: null }, include: { member: true, test: { include: { parameters: params } }, package: { include: { parameters: params } } } }, samples: true, reports: { select: { memberId: true } } },
  })
  for (const memberId of new Set(b.items.map((i) => i.memberId))) {
    if (b.reports.some((r) => r.memberId === memberId)) continue
    const items = b.items.filter((i) => i.memberId === memberId)
    const member = items[0]!.member
    const age = ageFrom(member.dateOfBirth)
    const unique = new Map(items.flatMap((i) => [...(i.test?.parameters ?? []), ...(i.package?.parameters ?? [])]).map((p) => [p.parameterId, p.parameter]))
    const sorted = [...unique.values()].sort((x, y) => x.group.localeCompare(y.group) || x.name.localeCompare(y.name))
    await tx.labReport.create({
      data: {
        code: `RPT${readableCode(8)}`, bookingId, memberId, laboratoryId: b.laboratoryId,
        title: items.map((i) => i.name).join(', ').slice(0, 160),
        isDemo: demoMode,
        collectedAt: b.samples.find((s) => s.memberId === memberId)?.collectedAt ?? b.scheduledStart,
        verificationCode: readableCode(12),
        parameters: {
          create: sorted.map((p, i) => {
            const r = pickRange(p.referenceRanges, member.gender, age)
            return { parameterId: p.id, name: p.name, group: p.group, unit: p.unit, refLow: r?.low, refHigh: r?.high, sortOrder: i }
          }),
        },
      },
    })
  }
}

export const saveResults = async (reportId: string, actorId: string, input: { remarks?: string | null; results: { parameterId: string; value: number | null; textValue?: string | null }[] }) =>
  db.$transaction(async (tx) => {
    const r = must(await tx.labReport.findUnique({ where: { id: reportId }, include: { parameters: true } }), 'Report')
    if (r.status === 'PUBLISHED') throw conflict('A published report cannot be edited', 'PUBLISHED')
    if (r.status === 'IN_REVIEW') throw conflict('This report is being checked. Ask the pathologist to send it back first.', 'IN_REVIEW')
    for (const v of input.results) {
      const p = r.parameters.find((x) => x.parameterId === v.parameterId)
      if (!p) throw badRequest('This report does not include that parameter')
      await tx.reportParameter.update({ where: { id: p.id }, data: { value: v.value, textValue: v.textValue, flag: flagFor(v.value, p.refLow, p.refHigh) } })
    }
    await tx.labReport.update({ where: { id: reportId }, data: { remarks: input.remarks, enteredById: actorId } })
  })

const fullReport = (id: string) =>
  db.labReport.findUniqueOrThrow({ where: { id }, include: { member: true, laboratory: true, parameters: { orderBy: { sortOrder: 'asc' } }, booking: { select: { code: true } } } })
type FullReport = Awaited<ReturnType<typeof fullReport>>

/** Hash of the clinical content. The public verify page compares it with the current row. */
export const contentHash = (r: { code: string; memberId: string; remarks: string | null; signedBy: string | null; parameters: { parameterId: string; value: number | null; textValue: string | null; unit: string; refLow: number | null; refHigh: number | null }[] }) =>
  sha256(JSON.stringify([r.code, r.memberId, r.remarks, r.signedBy, [...r.parameters].sort((a, b) => a.parameterId.localeCompare(b.parameterId)).map((p) => [p.parameterId, p.value, p.textValue, p.unit, p.refLow, p.refHigh])]))

const checkComplete = (r: FullReport) => {
  if (r.status === 'PUBLISHED') throw conflict('This report is already published', 'PUBLISHED')
  const blank = r.parameters.filter((p) => p.value === null && !p.textValue)
  if (blank.length) throw badRequest(`${blank.length} result${blank.length > 1 ? 's are' : ' is'} still empty: ${blank.slice(0, 3).map((p) => p.name).join(', ')}`, 'RESULTS_MISSING')
  if (!r.parameters.length && !r.remarks?.trim()) throw badRequest('Write the findings first', 'RESULTS_MISSING')
}

/** Hands the results to a pathologist. Nothing can be edited while they check. */
export const submitReport = async (reportId: string, actorId: string) => {
  const r = must(await db.labReport.findUnique({ where: { id: reportId }, select: { id: true } }), 'Report')
  checkComplete(await fullReport(r.id))
  const { count } = await db.labReport.updateMany({ where: { id: r.id, status: 'DRAFT' }, data: { status: 'IN_REVIEW', submittedById: actorId, submittedAt: new Date(), reviewNote: null } })
  if (!count) throw conflict('This report is already being checked', 'IN_REVIEW')
}
export const returnReport = async (reportId: string, reason: string) => {
  const { count } = await db.labReport.updateMany({ where: { id: reportId, status: 'IN_REVIEW' }, data: { status: 'DRAFT', reviewNote: reason } })
  if (!count) throw conflict('Only a report that is being checked can be sent back')
}

/**
 * Signs and publishes a report. The signature is the signed-in pathologist's own name, and the
 * person who entered or submitted the results can never sign them. Only the seed script passes null.
 */
export const publishReport = async (reportId: string, actorId: string | null, urgent = false) => {
  const r = await fullReport(reportId)
  checkComplete(r)
  if (actorId) {
    if (r.status !== 'IN_REVIEW') throw conflict('Send this report for checking first', 'NOT_SUBMITTED')
    if (actorId === r.enteredById || actorId === r.submittedById) throw new AppError(403, 'SAME_PERSON', 'Someone else must check the results you entered')
    const signer = await db.user.findUniqueOrThrow({ where: { id: actorId }, select: { profile: { select: { fullName: true } } } })
    r.signedBy = signer.profile?.fullName ?? null
  }
  if (!r.signedBy?.trim()) throw badRequest('Add the name of the doctor who signs this report', 'SIGNATURE_MISSING')
  const publishedAt = new Date()
  const fileKey = await storage.save('reports', await renderPdf({ ...r, publishedAt }))
  await runTx(async (tx, after) => {
    // Two reports of one booking published together must see each other, or neither would close the booking.
    if (r.bookingId) await lockBooking(tx, r.bookingId)
    const { count } = await tx.labReport.updateMany({ where: { id: r.id, status: r.status, submittedAt: r.submittedAt }, data: { status: 'PUBLISHED', publishedAt, fileKey, urgent, signedBy: r.signedBy, verifiedById: actorId, contentHash: contentHash(r) } })
    if (!count) throw conflict('Someone else just changed this report. Open it again.', 'STALE')
    if (!r.bookingId) return notify(tx, after, r.member.ownerId, { type: 'REPORT', title: 'Report ready', body: `${r.title} is ready to view.`, link: `/report/${r.id}` })
    const b = await tx.booking.findUniqueOrThrow({ where: { id: r.bookingId } })
    const waiting = await tx.labReport.count({ where: { bookingId: r.bookingId, status: { not: 'PUBLISHED' } } })
    if (waiting === 0 && b.status === 'TESTING') {
      await tx.sample.updateMany({ where: { bookingId: b.id, status: 'RECEIVED' }, data: { status: 'PROCESSED' } })
      await transition(tx, after, b.id, 'REPORT_READY', { actorId: actorId ?? undefined })
      await rewardReferral(tx, after, b.userId)
      await enqueue(tx, 'retest-reminder', { bookingId: b.id }, { runAt: new Date(publishedAt.getTime() + 180 * 86400_000), dedupeKey: `retest:${b.id}` })
    } else await notify(tx, after, b.userId, { type: 'REPORT', title: 'A report is ready', body: `${r.member.fullName}'s report is ready. Others are still in progress.`, link: `/report/${r.id}` })
    await enqueue(tx, 'report-email', { reportId: r.id }, { dedupeKey: `report-email:${r.id}` })
    if (urgent) {
      // The wording stays neutral because it can show on a locked phone.
      await notify(tx, after, b.userId, { type: 'REPORT', title: 'Please open your report now', body: 'Our laboratory doctor wants you to speak with a doctor soon. We will also call you.', link: `/report/${r.id}` })
      const t = await tx.supportTicket.create({
        data: { code: `TK${readableCode(6)}`, userId: b.userId, bookingId: b.id, category: 'REPORT', subject: 'Urgent: call about a report', messages: { create: { authorId: actorId, fromStaff: true, body: `Our laboratory doctor asked us to call you about report ${r.code}. Please speak with a doctor soon. If you feel unwell now, call 112.` } } },
      })
      after(() => realtime.emit('ops', 'ticket', { id: t.id }))
    }
  })
}

/** Regenerates the file if storage lost it: the database row is the source of truth. */
export const reportPdf = async (reportId: string) => {
  const r = await fullReport(reportId)
  if (r.status !== 'PUBLISHED') throw badRequest('This report is not published yet')
  if (r.fileKey) {
    const file = await storage.read(r.fileKey).catch(() => null)
    if (file) return { file, name: `${r.code}.pdf` }
  }
  const file = await renderPdf(r)
  await db.labReport.update({ where: { id: r.id }, data: { fileKey: await storage.save('reports', file) } })
  return { file, name: `${r.code}.pdf` }
}

/**
 * Emails the PDF, locked with the patient's date of birth (DDMMYYYY) because mailboxes get shared and forwarded.
 * The caller checks that this address may see the results. Returns false when email is not set up.
 */
export const emailReport = async (reportId: string, to: string, note = '') => {
  const r = await fullReport(reportId)
  if (r.status !== 'PUBLISHED') throw badRequest('This report is not published yet')
  const [y, m, d] = r.member.dateOfBirth.toISOString().slice(0, 10).split('-')
  const text = [
    `The lab report for ${r.member.fullName.split(' ')[0]} (${r.code}) is attached as a PDF.`,
    'To open it, type the date of birth of the person tested, as DDMMYYYY. For example, 5 March 1990 is 05031990.',
    r.urgent && 'Our laboratory doctor wants you to speak with a doctor soon about this report. If you feel unwell now, call 112.',
    note,
    `You can also read it in the ${BRAND.name} app.`,
    MEDICAL_DISCLAIMER,
  ].filter(Boolean).join('\n\n')
  return sendEmail(to, `Your ${BRAND.name} report ${r.code}`, text, [{ filename: `${r.code}.pdf`, content: await renderPdf(r, `${d}${m}${y}`) }])
}

const INK = '#10302E', MUTE = '#5B7573', LINE = '#D9E6E4', TEAL = '#0B7A75'
const COLOR = { LOW: '#9A5B00', HIGH: '#B3261E', NORMAL: INK, NONE: INK } as const
const when = (d: Date | null) => (d ? d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-')
/** pdfkit's built-in fonts only cover Latin-1. */
const latin = (s: string) => s.replace(/[–—]/g, '-').replace(/[₂]/g, '2').replace(/µ/g, 'u').replace(/[^\x20-\xff\n]/g, '?')

export const renderPdf = (r: FullReport, password?: string): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 48, left: 48, right: 48, bottom: 76 }, bufferPages: true, info: { Title: `${r.code}`, Author: BRAND.name },
      ...(password && { pdfVersion: '1.7ext3' as const, userPassword: password, permissions: { printing: 'highResolution' as const, copying: true, contentAccessibility: true } }) })
    const chunks: Buffer[] = []
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    const W = 499, X = 48
    doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(20).text(BRAND.name, X, 48)
    doc.fillColor(MUTE).font('Helvetica').fontSize(9).text(latin(`${r.laboratory.name}\n${r.laboratory.address}, ${r.laboratory.city} ${r.laboratory.pincode}`), X + 250, 48, { width: 249, align: 'right' })
    doc.moveTo(X, 92).lineTo(X + W, 92).strokeColor(LINE).stroke()

    const facts: [string, string][] = [
      ['Patient', `${r.member.fullName}, ${ageFrom(r.member.dateOfBirth, r.collectedAt)} y, ${r.member.gender.toLowerCase()}`], ['Report no.', r.code],
      ['Collected', when(r.collectedAt)], ['Booking', r.booking?.code ?? '-'],
      ['Reported', when(r.publishedAt)], ['Verify at', `${env.PUBLIC_API_URL.replace(/^https?:\/\//, '')}/verify/${r.verificationCode}`],
    ]
    facts.forEach(([k, v], i) => {
      const x = X + (i % 2) * 250, y = 104 + Math.floor(i / 2) * 17
      doc.fillColor(MUTE).font('Helvetica').fontSize(9).text(k, x, y, { width: 58, lineBreak: false })
      doc.fillColor(INK).font('Helvetica-Bold').text(latin(v), x + 58, y, { width: 190, height: 11, ellipsis: true })
    })
    let y = 164
    if (r.isDemo) {
      doc.rect(X, y, W, 22).fill('#FFF1D6')
      doc.fillColor('#7A4B00').font('Helvetica-Bold').fontSize(10).text(DEMO_DATA_LABEL, X, y + 6, { width: W, align: 'center' })
      y += 32
    }
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(latin(r.title), X, y, { width: W })
    y = doc.y + 10

    const cols = [0, 210, 290, 360]
    const header = () => {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(MUTE)
      ;['Test', 'Result', 'Unit', 'Reference range'].forEach((t, i) => doc.text(t, X + cols[i]!, y, { lineBreak: false }))
      y += 15
    }
    const room = (n: number) => {
      if (y + n < 760) return
      doc.addPage()
      y = 48
      if (r.parameters.length) header()
    }
    if (r.parameters.length) header()
    let group = ''
    for (const p of r.parameters) {
      if (p.group !== group) {
        room(44)
        group = p.group
        doc.rect(X, y, W, 18).fill('#EAF4F3')
        doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(9.5).text(latin(group), X + 6, y + 5, { lineBreak: false })
        y += 24
      }
      room(20)
      const off = p.flag === 'LOW' || p.flag === 'HIGH'
      doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(latin(p.name), X + 6, y, { width: 200, height: 12, ellipsis: true })
      doc.fillColor(COLOR[p.flag]).font(off ? 'Helvetica-Bold' : 'Helvetica').text(latin(p.value !== null ? String(p.value) : p.textValue ?? '-'), X + cols[1]!, y, { width: 78, lineBreak: false })
      doc.fillColor(MUTE).font('Helvetica').text(latin(p.unit), X + cols[2]!, y, { lineBreak: false })
      doc.text(latin(rangeText(p.refLow, p.refHigh)), X + cols[3]!, y, { lineBreak: false })
      if (off) doc.fillColor(COLOR[p.flag]).font('Helvetica-Bold').fontSize(8.5).text(FLAG_LABELS[p.flag], X, y, { width: W, align: 'right', lineBreak: false })
      y += 15
      doc.moveTo(X, y).lineTo(X + W, y).strokeColor(LINE).lineWidth(0.5).stroke()
      y += 5
    }
    if (r.remarks) {
      room(60)
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(r.parameters.length ? 'Remarks' : 'Findings', X, y + 8)
      doc.font('Helvetica').fontSize(9.5).text(latin(r.remarks), X, doc.y + 4, { width: W })
      y = doc.y
    }
    room(50)
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(latin(r.signedBy ?? ''), X, y + 18, { width: W, align: 'right' })
    doc.fillColor(MUTE).font('Helvetica').fontSize(8.5).text('Authorised signatory', { width: W, align: 'right' })

    const pages = doc.bufferedPageRange()
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i)
      doc.page.margins.bottom = 0
      doc.fillColor(MUTE).font('Helvetica').fontSize(7.5).text(latin(MEDICAL_DISCLAIMER), X, 786, { width: W - 60 })
      doc.text(`Page ${i + 1} of ${pages.count}`, X, 786, { width: W, align: 'right' })
    }
    doc.end()
  })

/** Deletes every document we hold for a person. Used by account deletion. */
export const purgeFiles = async (fileKeys: (string | null)[]) => {
  for (const k of fileKeys) if (k) await storage.remove(k)
}
