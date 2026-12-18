import crypto from 'node:crypto'
import net from 'node:net'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { env } from '../src/core'
import { runDueJobs } from '../src/jobs'
import { transition, visitNoticeAt } from '../src/services/bookings'
import { createDrafts, publishReport } from '../src/services/reports'
import { simulateTick } from '../src/services/tracking'
import { northPincodes } from '../prisma/north-pincodes'
import { Client, app, dayFromNow, db, freeSlot, login, newCustomer, newPhone, orderFor, pathOf, staffLogin } from './helpers'

let admin: Client, ops: Client, lab: Client, doctor: Client, path: Client
beforeAll(async () => {
  ;[admin, ops, lab, doctor, path] = await Promise.all([staffLogin('admin'), staffLogin('ops'), staffLogin('lab'), staffLogin('doctor'), staffLogin('pathologist')])
})
const box = { boxId: 'box-7', boxTempC: 4.5 }
const statusOf = async (c: Client, id: string) => (await c.get(`/bookings/${id}`)).status
const jobsNow = async () => {
  await db.job.updateMany({ where: { status: 'QUEUED', type: { in: ['assign-collector', 'refund', 'push'] } }, data: { runAt: new Date(0) } })
  await runDueJobs()
}
const payLink = async (url: string, outcome: 'success' | 'fail') => {
  const path = url.replace(/^https?:\/\/[^/]+/, '')
  expect((await request(app).get(path)).text).toContain('sandbox')
  return request(app).post(`${path}/sandbox`).type('form').send({ outcome })
}

describe('sign in', () => {
  it('rejects a wrong code, then accepts the right one once', async () => {
    const phone = newPhone(), c = new Client()
    const { demoCode } = await c.post('/auth/otp/request', { phone })
    expect((await c.raw.post('/auth/otp/verify', { phone, code: demoCode === '000000' ? '111111' : '000000' })).status).toBe(400)
    await c.post('/auth/otp/verify', { phone, code: demoCode })
    expect((await c.raw.post('/auth/otp/verify', { phone, code: demoCode })).status).toBe(400)
  })
  it('signs in by email code, and the owner of an address wins over an unconfirmed claim', async () => {
    const email = `e${crypto.randomUUID().slice(0, 8)}@example.com`
    // Someone types the address into their own account without confirming it.
    const squatter = await login(newPhone())
    await squatter.post('/me/register', { fullName: 'Squatter Test', email, gender: 'OTHER', dateOfBirth: '1990-01-01', consents: { HEALTH_DATA: true, AI_ANALYSIS: false, MARKETING: false } })
    const c = new Client(), { demoCode } = await c.post('/auth/otp/request', { email: email.toUpperCase() })
    expect(demoCode).toMatch(/^\d{6}$/)
    await c.post('/auth/otp/verify', { email, code: demoCode })
    const owner = await db.user.findFirstOrThrow({ where: { email } })
    expect(owner.phone).toBeNull()
    expect(owner.emailVerifiedAt).not.toBeNull()
    expect((await squatter.get('/me')).email).toBeNull()
    // A second sign-in reaches the same account. (Skip the 30-second wait between codes.)
    await db.otpChallenge.updateMany({ where: { identifier: email }, data: { createdAt: new Date(Date.now() - 120_000) } })
    const again = new Client(), code2 = (await again.post('/auth/otp/request', { email })).demoCode
    await again.post('/auth/otp/verify', { email, code: code2 })
    expect(await db.user.count({ where: { email } })).toBe(1)
  })
  it('sends staff who use an email code to the password sign-in', async () => {
    const email = 'ops@demo.healthician.example', c = new Client()
    const { demoCode } = await c.post('/auth/otp/request', { email })
    expect((await c.raw.post('/auth/otp/verify', { email, code: demoCode })).body.error.code).toBe('USE_STAFF_LOGIN')
  })
  it('says so when the code cannot be sent, and lets the person try again straight away', async () => {
    const email = `f${crypto.randomUUID().slice(0, 8)}@example.com`, c = new Client()
    const saved = { host: env.SMTP_HOST, port: env.SMTP_PORT }
    Object.assign(env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: 1 }) // nothing listens there
    try {
      const r = await c.raw.post('/auth/otp/request', { email })
      expect(r.status).toBe(503)
      expect(r.body.error.code).toBe('OTP_UNAVAILABLE')
    } finally {
      Object.assign(env, { SMTP_HOST: saved.host, SMTP_PORT: saved.port })
    }
    expect((await c.post('/auth/otp/request', { email })).demoCode).toMatch(/^\d{6}$/)
  })
  it('blocks a code after too many guesses', async () => {
    const phone = newPhone(), c = new Client()
    const { demoCode } = await c.post('/auth/otp/request', { phone })
    const bad = demoCode === '123456' ? '654321' : '123456'
    for (let i = 0; i < 6; i++) await c.raw.post('/auth/otp/verify', { phone, code: bad })
    expect((await c.raw.post('/auth/otp/verify', { phone, code: demoCode })).status).toBeGreaterThanOrEqual(400)
  })
  it('rotates refresh tokens and shuts the session when an old one is replayed', async () => {
    const c = await login(newPhone())
    const next = await c.post('/auth/refresh', { refreshToken: c.refreshToken })
    await db.session.updateMany({ data: { lastUsedAt: new Date(Date.now() - 3600_000) } })
    expect((await c.raw.post('/auth/refresh', { refreshToken: c.refreshToken })).status).toBe(401)
    expect((await c.raw.post('/auth/refresh', { refreshToken: next.refreshToken })).status).toBe(401)
  })
  it('ends access on sign out', async () => {
    const c = await login(newPhone())
    await c.post('/auth/logout')
    expect((await c.raw.post('/auth/refresh', { refreshToken: c.refreshToken })).status).toBe(401)
  })
  it('recovers an account through email and a new number', async () => {
    const email = `r${Date.now()}@example.com`
    const { c, userId } = await newCustomer({ email })
    const a = new Client(), phone = newPhone()
    expect((await a.post('/auth/recover/start', { email })).demoCode, 'an unconfirmed email cannot recover an account').toBeUndefined()
    const codes = await c.post('/me/email/request')
    expect((await c.raw.post('/me/email/confirm', { code: codes.demoCode })).status, 'the phone code is needed too').toBe(422)
    expect((await c.post('/me/email/confirm', { code: codes.demoCode, currentCode: codes.currentDemoCode })).emailVerified).toBe(true)
    const { demoCode } = await a.post('/auth/recover/start', { email })
    const { recoveryToken } = await a.post('/auth/recover/verify', { email, code: demoCode })
    const second = await a.post('/auth/recover/phone', { recoveryToken, phone })
    const s = await a.post('/auth/recover/complete', { recoveryToken, phone, code: second.demoCode })
    expect((await new Client(s.accessToken).get('/me')).id).toBe(userId)
    expect((await c.raw.post('/auth/refresh', { refreshToken: c.refreshToken })).status).toBe(401)
    expect((await a.raw.post('/auth/recover/start', { email: 'nobody@example.com' })).status).toBe(200)
  })
  it('changes the number only with a code from the current phone', async () => {
    const { c, phone } = await newCustomer()
    const next = newPhone(), r = await c.post('/me/phone/request', { phone: next })
    const wrong = r.currentDemoCode === '123456' ? '654321' : '123456'
    expect((await c.raw.post('/me/phone/confirm', { phone: next, code: r.demoCode, currentCode: wrong })).body.error.code).toBe('OTP_WRONG')
    expect((await c.get('/me')).phone).toBe(phone)
    expect((await c.post('/me/phone/confirm', { phone: next, code: r.demoCode, currentCode: r.currentDemoCode })).phone).toBe(next)
  })
  it('makes office staff and doctors use their password, while collectors use a code', async () => {
    for (const [key, status] of [['SUPER_ADMIN', 403], ['DOCTOR', 403], ['COLLECTOR', 200]] as const) {
      const phone = newPhone(), role = await db.role.findUniqueOrThrow({ where: { key } })
      await db.user.create({ data: { phone, roleId: role.id, referralCode: `T${phone}` } })
      const c = new Client(), { demoCode } = await c.post('/auth/otp/request', { phone })
      expect((await c.raw.post('/auth/otp/verify', { phone, code: demoCode })).status, key).toBe(status)
    }
  })
  it('sends one code when a number is requested many times at once', async () => {
    const phone = newPhone()
    const all = await Promise.all(Array.from({ length: 5 }, () => new Client().raw.post('/auth/otp/request', { phone })))
    expect(all.filter((r) => r.status === 200)).toHaveLength(1)
  })
  it('needs the health data consent to register', async () => {
    const c = await login(newPhone())
    const r = await c.raw.post('/me/register', { fullName: 'No Consent', gender: 'MALE', dateOfBirth: '1990-01-01', consents: { HEALTH_DATA: false, AI_ANALYSIS: false, MARKETING: false } })
    expect(r.status).toBe(422)
  })
})

describe('access control', () => {
  it('refuses anonymous and customer access to staff routes', async () => {
    const { c } = await newCustomer()
    for (const p of ['/admin/dashboard', '/admin/customers', '/admin/reports', '/admin/audit', '/admin/catalog/tests', '/collector/jobs', '/doctor/consultations']) {
      expect((await new Client().raw.get(p)).status, p).toBe(401)
      expect((await c.raw.get(p)).status, p).toBe(403)
    }
  })
  it('limits each staff role to its own work', async () => {
    expect((await ops.raw.get('/admin/roles')).status).toBe(403)
    expect((await ops.raw.put(`/admin/reports/${crypto.randomUUID()}/results`, { results: [] })).status).toBe(403)
    expect((await lab.raw.post(`/admin/payments/${crypto.randomUUID()}/refund`, { amount: 1, reason: 'test' })).status).toBe(403)
    expect((await doctor.raw.get('/admin/customers')).status).toBe(403)
  })
  it('hides one customer’s data from another', async () => {
    const a = await newCustomer(), b = await newCustomer()
    const booking = await a.c.post('/bookings', await orderFor(a, 'tsh'))
    expect((await b.c.raw.get(`/bookings/${booking.id}`)).status).toBe(404)
    expect((await b.c.raw.post(`/bookings/${booking.id}/cancel`, { reason: 'not mine' })).status).toBe(404)
    expect((await b.c.raw.get(`/health/${a.memberId}/summary`)).status).toBeGreaterThanOrEqual(403)
    const stolen = await orderFor(b, 'tsh')
    expect((await b.c.raw.post('/bookings', { ...stolen, addressId: a.address.id })).status).toBe(404)
    expect((await b.c.raw.post('/bookings/quote', { type: 'HOME_COLLECTION', items: [{ ...stolen.items[0], memberIds: [a.memberId] }] })).status).toBeGreaterThanOrEqual(403)
  })
  it('shares a family member only after acceptance, and only what was granted', async () => {
    const a = await newCustomer(), b = await newCustomer()
    await a.c.post(`/family/${a.memberId}/grants`, { phone: b.phone, canViewReports: false, canBook: true, canManageHealth: false })
    expect((await b.c.raw.get(`/family/${a.memberId}/bookings`)).status).toBeGreaterThanOrEqual(403)
    const { invites } = await b.c.get('/family')
    await b.c.post(`/family/grants/${invites[0].id}/accept`)
    expect((await b.c.raw.get(`/family/${a.memberId}/bookings`)).status).toBe(200)
    expect((await b.c.raw.get(`/reports?memberId=${a.memberId}`)).status).toBeGreaterThanOrEqual(403)
    expect((await b.c.raw.get(`/health/${a.memberId}/summary`)).status).toBeGreaterThanOrEqual(403)
    await a.c.post(`/family/${a.memberId}/grants`, { phone: b.phone, canViewReports: true, canBook: true, canManageHealth: false })
    expect((await b.c.raw.get(`/reports?memberId=${a.memberId}`)).status, 'more access needs a new acceptance').toBeGreaterThanOrEqual(403)
    await a.c.del(`/family/grants/${invites[0].id}`)
    expect((await b.c.raw.get(`/family/${a.memberId}/bookings`)).status).toBeGreaterThanOrEqual(403)
  })
})

describe('catalogue', () => {
  const c = new Client()
  it('searches names, aliases and parameters', async () => {
    const find = async (q: string, extra = '') => (await c.get(`/catalog/search?q=${encodeURIComponent(q)}${extra}`)).items.map((i: any) => i.slug)
    expect(await find('cbc')).toContain('complete-blood-count')
    expect(await find('ferritin')).toContain('iron-studies')
    expect(await find('mri')).toContain('mri-brain')
    expect(await find('zzzzzz')).toEqual([])
    expect((await c.raw.get('/catalog/search?q=%25')).body.items).toEqual([])
  })
  it('sorts, filters and pages without repeats', async () => {
    const p1 = await c.get('/catalog/search?sort=price_asc&limit=10'), p2 = await c.get('/catalog/search?sort=price_asc&limit=10&page=2')
    const prices = [...p1.items, ...p2.items].map((i: any) => i.discountedPrice)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
    expect(new Set([...p1.items, ...p2.items].map((i: any) => i.id)).size).toBe(20)
    expect((await c.get('/catalog/search?noFasting=true&limit=50')).items.every((i: any) => i.fastingHours === 0)).toBe(true)
  })
  it('compares packages', async () => {
    const { items } = await c.get('/catalog/search?kind=PACKAGE&limit=3')
    const r = await c.get(`/catalog/compare?ids=${items.map((i: any) => i.id).join(',')}`)
    expect(r.packages).toHaveLength(3)
    expect(r.rows.every((x: any) => x.included.length === 3 && x.included.some(Boolean))).toBe(true)
  })
  it('says when a pincode is not covered', async () => {
    expect((await c.get('/catalog/serviceability/122001')).serviceable).toBe(true)
    expect((await c.get('/catalog/serviceability/799999')).serviceable).toBe(false)
  })
})

describe('collectors by pincode', () => {
  const bookIn = async (pincode: string, city: string) => {
    const who = await newCustomer()
    who.address = await who.c.post('/addresses', { label: 'Other', line1: '1 Test Road', city, state: 'Test', pincode, lat: 28.6, lng: 77.2 })
    const b = await who.c.post('/bookings', await orderFor(who, 'complete-blood-count', { slotId: (await freeSlot(who.c, 4, `pincode=${pincode}`)).id }))
    await jobsNow()
    return { who, b, collector: (await who.c.get(`/bookings/${b.id}`)).collector }
  }
  it('has someone for every pincode in Delhi, Noida, Ghaziabad and Haryana', async () => {
    const pins = Object.values(northPincodes).flatMap((p) => p.split(' '))
    expect(new Set(pins).size).toBe(pins.length)
    for (const p of ['110001', '201301', '201310', '201001', '122001', '121001', '125055', '134109']) expect(pins).toContain(p)
    const covered = await db.serviceArea.count({ where: { pincode: { in: pins }, collectors: { some: { collector: { active: true, user: { status: 'ACTIVE' } } } } } })
    expect(covered).toBe(pins.length)
    const list = await ops.get('/admin/collectors?q=201301')
    expect(list.items).toHaveLength(1)
    expect(list.items[0]).toMatchObject({ pincodes: ['201301'], districts: ['Noida and Greater Noida'] })
    expect(list.covered).toBe(list.served)
  })
  it('sends the collector for that pincode, then one from the same district', async () => {
    const { who, b, collector } = await bookIn('125055', 'Sirsa')
    expect(collector.employeeCode).toBe('PHL-125055')
    const col = await login(collector.phone)
    await col.post(`/collector/jobs/${b.id}/decline`, { reason: 'Away today' })
    await jobsNow()
    const next = (await who.c.get(`/bookings/${b.id}`)).collector
    expect(next.employeeCode).not.toBe('PHL-125055')
    const row = (await ops.get(`/admin/bookings/${b.id}/collectors`)).find((c: any) => c.id === next.id)
    expect(row).toMatchObject({ covers: 'NEARBY', areas: 'Sirsa' })
  })
  it('lets operations change who covers a pincode, within the laboratory', async () => {
    const [c] = (await ops.get('/admin/collectors?q=110001')).items
    await ops.patch(`/admin/collectors/${c.id}`, { pincodes: ['110001', '110002'] })
    expect((await ops.get('/admin/collectors?q=110002')).items.map((x: any) => x.id)).toContain(c.id)
    expect((await ops.raw.patch(`/admin/collectors/${c.id}`, { pincodes: ['560001'] })).status, 'another laboratory serves it').toBe(400)
    await ops.patch(`/admin/collectors/${c.id}`, { pincodes: ['110001'] })
  })
  it('keeps collectors when a laboratory is saved again', async () => {
    const l = (await admin.get('/admin/catalog/laboratories?q=Gurugram&kind=LAB')).items[0], before = await db.collectorArea.count()
    await admin.patch(`/admin/catalog/laboratories/${l.id}`, { pincodes: l.pincodes })
    expect(await db.collectorArea.count()).toBe(before)
    expect((await db.serviceArea.findUniqueOrThrow({ where: { pincode: '125055' } })).city).toBe('Sirsa')
  })
})

describe('home collection, start to finish', () => {
  it('runs from cash booking to a verified, shareable report', async () => {
    const who = await newCustomer()
    const body = await orderFor(who, 'complete-blood-count')
    const b = await who.c.post('/bookings', body)
    expect(b.status).toBe('CONFIRMED')
    expect((await who.c.post('/bookings', body)).id, 'a repeated tap must not book twice').toBe(b.id)

    const choices = await ops.get(`/admin/bookings/${b.id}/collectors`)
    await ops.post(`/admin/bookings/${b.id}/assign`, { collectorId: choices.find((x: any) => !x.clash).id })
    const assigned = await who.c.get(`/bookings/${b.id}`)
    expect(assigned.status).toBe('COLLECTOR_ASSIGNED')
    const after = await ops.get(`/admin/bookings/${b.id}/collectors`)
    expect(after.find((x: any) => x.phone === assigned.collector.phone), 'a booking never clashes with itself').toMatchObject({ current: true, clash: false })
    const col = await login(assigned.collector.phone)
    // The demo booking is on the way already, so finish it before starting this one.
    await db.booking.updateMany({ where: { status: 'COLLECTOR_EN_ROUTE', id: { not: b.id } }, data: { status: 'SAMPLE_COLLECTED' } })
    const job = await col.get(`/collector/jobs/${b.id}`)
    expect(JSON.stringify(job), 'the collector must not see the code').not.toContain('collectionCode')
    expect(job.cashDue).toBe(b.total)

    expect((await col.raw.post(`/collector/jobs/${b.id}/arrive`)).status).toBe(409)
    await col.post(`/collector/jobs/${b.id}/accept`)
    await col.post(`/collector/jobs/${b.id}/start`)
    await col.post(`/collector/jobs/${b.id}/location`, { lat: 28.47, lng: 77.04, accuracy: 12 })
    const track = await who.c.get(`/bookings/${b.id}/tracking`)
    expect(track.location).toMatchObject({ lat: 28.47, simulated: false })
    expect(track.eta.minutes).toBeGreaterThan(0)

    await col.post(`/collector/jobs/${b.id}/arrive`)
    const { collectionCode } = await who.c.get(`/bookings/${b.id}`)
    const samples = job.samples.map((s: any, i: number) => ({ sampleId: s.id, barcode: `T${Date.now()}${i}` }))
    const wrong = collectionCode === '0000' ? '1111' : '0000'
    expect((await col.raw.post(`/collector/jobs/${b.id}/collect`, { code: wrong, samples, cashReceived: true, ...box })).body.error.code).toBe('CODE_WRONG')
    expect((await col.raw.post(`/collector/jobs/${b.id}/collect`, { code: collectionCode, samples, ...box })).body.error.code).toBe('CASH_DUE')
    for (let i = 0; i < 5; i++) await col.raw.post(`/collector/jobs/${b.id}/collect`, { code: wrong, samples, cashReceived: true, ...box })
    expect((await col.raw.post(`/collector/jobs/${b.id}/collect`, { code: collectionCode, samples, cashReceived: true, ...box })).body.error.code, 'five wrong codes block even the right one').toBe('CODE_LOCKED')
    await ops.post(`/admin/bookings/${b.id}/visit-code`)
    const renewed = (await who.c.get(`/bookings/${b.id}`)).collectionCode
    expect((await col.raw.post(`/collector/jobs/${b.id}/collect`, { code: renewed, samples, cashReceived: true, boxId: undefined })).status, 'a cold box reading is needed').toBe(422)
    await col.post(`/collector/jobs/${b.id}/collect`, { code: renewed, samples, cashReceived: true, ...box })
    expect((await col.get('/collector/jobs?scope=done')).map((j: any) => j.id)).toContain(b.id)
    await db.collectorAssignment.updateMany({ where: { bookingId: b.id, status: 'COMPLETED' }, data: { endedAt: new Date(Date.now() - 25 * 3600_000) } })
    expect((await col.raw.get(`/collector/jobs/${b.id}`)).status, 'the address is hidden a day later').toBe(404)
    expect((await who.c.get(`/bookings/${b.id}`)).paymentStatus).toBe('PAID')

    expect((await lab.raw.post(`/admin/bookings/${b.id}/receive`, { boxTempC: 14 })).body.error.code, 'a warm box needs a written decision').toBe('TEMP_NOTE_NEEDED')
    await lab.post(`/admin/bookings/${b.id}/receive`, { boxTempC: 14, note: 'EDTA tube, stable at this temperature' })
    const carried = await who.c.get(`/bookings/${b.id}`)
    expect(carried).toMatchObject({ boxId: 'BOX-7', boxTempCollected: 4.5, boxTempReceived: 14 })
    expect(carried, 'the laboratory note stays with staff').not.toHaveProperty('boxNote')
    await lab.post(`/admin/bookings/${b.id}/start-testing`)
    const [draft] = (await ops.get(`/admin/bookings/${b.id}`)).reports
    expect((await who.c.raw.get(`/reports/${draft.id}`)).status, 'drafts stay private').toBe(404)
    const full = await lab.get(`/admin/reports/${draft.id}`)
    expect((await lab.raw.post(`/admin/reports/${draft.id}/submit`)).body.error.code).toBe('RESULTS_MISSING')
    await lab.put(`/admin/reports/${draft.id}/results`, { results: full.parameters.map((p: any) => ({ parameterId: p.parameterId, value: p.name === 'Hemoglobin' ? 9.5 : (p.refLow + p.refHigh) / 2 })) })
    expect((await path.raw.post(`/admin/reports/${draft.id}/publish`)).body.error.code).toBe('NOT_SUBMITTED')
    await lab.post(`/admin/reports/${draft.id}/submit`)
    expect((await lab.raw.post(`/admin/reports/${draft.id}/publish`)).status, 'the laboratory cannot sign').toBe(403)
    expect((await admin.raw.post(`/admin/reports/${draft.id}/publish`)).status, 'nor can the top administrator').toBe(403)
    expect((await lab.raw.put(`/admin/reports/${draft.id}/results`, { results: [] })).body.error.code).toBe('IN_REVIEW')
    expect((await who.c.raw.get(`/reports/${draft.id}`)).status, 'still private while it is checked').toBe(404)
    await path.post(`/admin/reports/${draft.id}/return`, { reason: 'Please repeat hemoglobin' })
    expect(await lab.get(`/admin/reports/${draft.id}`)).toMatchObject({ status: 'DRAFT', reviewNote: 'Please repeat hemoglobin' })
    await lab.post(`/admin/reports/${draft.id}/submit`)
    const { id: pathId } = await path.get('/me')
    await db.labReport.update({ where: { id: draft.id }, data: { enteredById: pathId } })
    expect((await path.raw.post(`/admin/reports/${draft.id}/publish`)).body.error.code, 'nobody signs their own entries').toBe('SAME_PERSON')
    await db.labReport.update({ where: { id: draft.id }, data: { enteredById: null } })
    await path.post(`/admin/reports/${draft.id}/publish`, { urgent: true })
    expect((await lab.raw.put(`/admin/reports/${draft.id}/results`, { results: [] })).status, 'published results are final').toBe(409)
    expect((await who.c.get('/tickets'))[0]).toMatchObject({ subject: 'Urgent: call about a report', status: 'OPEN' })

    expect(await statusOf(who.c, b.id)).toBe('REPORT_READY')
    const report = await who.c.get(`/reports/${draft.id}`)
    expect(report.signedBy, 'the signature is the signed-in pathologist').toBe('Dr. Meenal Joshi (demo)')
    expect(report).not.toHaveProperty('enteredById')
    const hb = report.parameters.find((p: any) => p.code === 'HB')
    expect(hb).toMatchObject({ value: 9.5, flag: 'LOW', refLow: 12, refHigh: 15 })
    expect(report.isDemo, 'non-production reports carry the demo label').toBe(true)

    const explain = await who.c.post(`/reports/${draft.id}/explain`)
    expect(explain).toMatchObject({ engine: 'rules', aiConsent: false })

    const { url } = await who.c.get(`/reports/${draft.id}/pdf-link`)
    const pdf = await request(app).get(pathOf(url).slice(1)).buffer(true).parse((r, cb) => { const d: Buffer[] = []; r.on('data', (x) => d.push(x)); r.on('end', () => cb(null, Buffer.concat(d))) })
    expect(pdf.headers['content-type']).toBe('application/pdf')
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await request(app).get('/files/' + url.split('/files/')[1]!.slice(0, -3) + 'abc')).status).toBeGreaterThanOrEqual(400)

    const share = await who.c.post(`/reports/${draft.id}/shares`, { hours: 1 })
    const sharePath = share.url.replace(/^https?:\/\/[^/]+/, '')
    expect((await request(app).get(sharePath)).status).toBe(200)
    await who.c.del(`/reports/${draft.id}/shares/${share.id}`)
    expect((await request(app).get(sharePath)).status).toBe(410)

    const verify = report.verifyUrl.replace(/^https?:\/\/[^/]+/, '')
    const page = await request(app).get(verify)
    expect(page.text).toContain('Genuine report')
    expect(page.text).not.toContain('Test Person')
    await db.reportParameter.updateMany({ where: { reportId: draft.id, name: 'Hemoglobin' }, data: { value: 14 } })
    expect((await request(app).get(verify)).text, 'tampering is visible').toContain('no longer match')
    expect((await request(app).get('/verify/NOTACODE1234')).status).toBe(404)

    await who.c.post(`/bookings/${b.id}/rate`, { rating: 5 })
    expect((await who.c.raw.post(`/bookings/${b.id}/rate`, { rating: 1 })).status).toBe(409)
    expect((await who.c.get('/notifications')).items.length).toBeGreaterThan(3)

    // The free call that comes with the report.
    const doc = (await who.c.get('/catalog/doctors?q=Asha')).items[0]
    const free = async (n: number) => (await who.c.get(`/consultations/slots?doctorId=${doc.id}&date=${dayFromNow(n)}`)).find((s: any) => s.available).startAt
    const call = { doctorId: doc.id, memberId: who.memberId, reason: 'Explain my report', shareReports: true, freeForReportId: draft.id }
    const made = await who.c.post('/consultations', { ...call, startAt: await free(4) })
    expect(made).toMatchObject({ status: 'SCHEDULED', fee: 0 })
    expect((await who.c.get(`/reports/${draft.id}`)).freeCall.consultationId).toBe(made.id)
    expect((await who.c.raw.post('/consultations', { ...call, startAt: await free(5) })).body.error.code).toBe('FREE_CALL_USED')
    await who.c.post(`/consultations/${made.id}/cancel`, { reason: 'Another day' })
    expect((await who.c.get(`/reports/${draft.id}`)).freeCall.consultationId, 'a cancelled call can be booked again').toBeNull()
    await db.labReport.update({ where: { id: draft.id }, data: { publishedAt: new Date(Date.now() - 15 * 86400_000) } })
    expect((await who.c.get(`/reports/${draft.id}`)).freeCall).toBeNull()
    expect((await who.c.raw.post('/consultations', { ...call, startAt: await free(5) })).body.error.code).toBe('FREE_CALL_USED')
    const other = await newCustomer()
    expect((await other.c.raw.post('/consultations', { ...call, memberId: other.memberId, startAt: await free(5) })).status, 'someone else cannot use it').toBe(404)
  })

  it('asks for a new sample at no charge when the lab rejects one', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh'))
    await db.booking.update({ where: { id: b.id }, data: { status: 'SAMPLE_RECEIVED' } })
    const s = await db.sample.findFirstOrThrow({ where: { bookingId: b.id } })
    await db.sample.update({ where: { id: s.id }, data: { status: 'RECEIVED', barcode: `REJ${Date.now()}` } })
    await lab.post(`/admin/samples/${s.id}/reject`, { reason: 'Clotted' })
    const after = await who.c.get(`/bookings/${b.id}`)
    expect(after).toMatchObject({ status: 'CONFIRMED', total: b.total })
    expect(after.samples[0]).toMatchObject({ status: 'PENDING', barcode: null, rejectionReason: 'Clotted' })
    await who.c.post(`/bookings/${b.id}/reschedule`, { slotId: (await freeSlot(who.c, 3)).id })
  })
})

describe('reports by email', () => {
  const inbox: { to: string; raw: string }[] = []
  let refuse = false
  // Just enough of a mail server to receive what nodemailer really sends.
  const server = net.createServer((s) => {
    let buf = '', to = '', data = false
    s.on('error', () => {})
    s.write('220 test\r\n')
    s.on('data', (chunk) => {
      buf += chunk
      for (;;) {
        const end = data ? '\r\n.\r\n' : '\r\n', at = buf.indexOf(end)
        if (at < 0) return
        const line = buf.slice(0, at)
        buf = buf.slice(at + end.length)
        if (data) { inbox.push({ to, raw: line }); data = false; s.write('250 ok\r\n'); continue }
        if (/^RCPT/i.test(line)) to = /<(.+)>/.exec(line)![1]!
        if (/^DATA/i.test(line)) data = true
        s.write(data ? '354 go\r\n' : /^RCPT/i.test(line) && refuse ? `550 ${to} is unknown\r\n` : '250 ok\r\n')
      }
    })
  })
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    Object.assign(env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: (server.address() as net.AddressInfo).port })
  })
  afterAll(() => {
    env.SMTP_HOST = undefined
    server.close()
  })

  const confirmed = async () => {
    const who = await newCustomer(), email = `m${crypto.randomUUID()}@example.com`
    await db.user.update({ where: { id: who.userId }, data: { email, emailVerifiedAt: new Date() } })
    return { ...who, email }
  }
  /** A signed report on a real booking, without walking through the visit again. */
  const published = async (who: Awaited<ReturnType<typeof newCustomer>>, bookedBy = who.userId) => {
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh'))
    await db.booking.update({ where: { id: b.id }, data: { status: 'TESTING', userId: bookedBy } })
    await db.$transaction((tx) => createDrafts(tx, b.id))
    const r = await db.labReport.findFirstOrThrow({ where: { bookingId: b.id } })
    await db.reportParameter.updateMany({ where: { reportId: r.id }, data: { value: 2 } })
    await db.labReport.update({ where: { id: r.id }, data: { signedBy: 'Dr. Test' } })
    await publishReport(r.id, null)
    await jobsNow()
    return r
  }
  const mailsTo = (email: string) => inbox.filter((m) => m.to === email)
  const pdfIn = (raw: string) => Buffer.from(/filename="?RPT\w+\.pdf"?[\s\S]*?\r\n\r\n([A-Za-z0-9+/=\r\n]+)/.exec(raw)?.[1] ?? '', 'base64').toString('latin1')

  it('attaches the locked PDF once it is signed, and again on request', async () => {
    const who = await confirmed(), r = await published(who)
    expect(mailsTo(who.email)).toHaveLength(1)
    expect(pdfIn(mailsTo(who.email)[0]!.raw)).toMatch(/^%PDF-[\s\S]*\/Encrypt/)
    expect(await who.c.post(`/reports/${r.id}/email`)).toEqual({ sent: true })
    expect(mailsTo(who.email)).toHaveLength(2)
    const stranger = await confirmed()
    expect((await stranger.c.raw.post(`/reports/${r.id}/email`)).status, 'nobody can email themselves another report').toBe(404)
    expect(mailsTo(stranger.email)).toHaveLength(0)
  })

  it('sends only a notice to someone who may not see the results', async () => {
    const booker = await confirmed(), patient = await newCustomer()
    await published(patient, booker.userId)
    expect(mailsTo(booker.email)).toHaveLength(1)
    expect(mailsTo(booker.email)[0]!.raw).not.toContain('.pdf')
  })

  it('needs a confirmed email, and says so when sending fails or is off', async () => {
    const who = await newCustomer({ email: `u${Date.now()}@example.com` }), r = await published(who)
    const ask = async () => (await who.c.raw.post(`/reports/${r.id}/email`)).body.error?.code
    expect(inbox.some((m) => m.to.startsWith('u')), 'an unconfirmed address gets nothing').toBe(false)
    expect(await ask()).toBe('EMAIL_UNCONFIRMED')
    await db.user.update({ where: { id: who.userId }, data: { emailVerifiedAt: new Date() } })
    refuse = true
    expect(await ask()).toBe('EMAIL_FAILED')
    refuse = false
    const host = env.SMTP_HOST
    env.SMTP_HOST = undefined
    expect(await ask()).toBe('EMAIL_OFF')
    env.SMTP_HOST = host
  })
})

describe('changes before testing', () => {
  const couple = async (over: Record<string, unknown> = {}) => {
    const who = await newCustomer()
    const partner = await who.c.post('/family', { relation: 'SPOUSE', fullName: 'Second Person', gender: 'MALE', dateOfBirth: '1988-03-02' })
    const item = await who.c.get('/catalog/packages/essential-full-body')
    const items = [{ kind: 'PACKAGE', id: item.id, memberIds: [who.memberId, partner.id] }]
    return { who, partner, order: await orderFor(who, 'essential-full-body', { kind: 'PACKAGE', items, expectedTotal: (await who.c.post('/bookings/quote', { type: 'HOME_COLLECTION', items, ...over })).total, ...over }) }
  }
  it('takes one person off and refunds exactly their share', async () => {
    const { who, partner, order } = await couple({ paymentMethod: 'ONLINE', couponCode: 'FIRST20' })
    const b = await who.c.post('/bookings', order)
    expect((await who.c.raw.post(`/bookings/${b.id}/cancel-member`, { memberId: partner.id, reason: 'Travelling' })).body.error.code).toBe('PAYMENT_PENDING')
    await payLink((await who.c.post(`/bookings/${b.id}/pay`)).checkoutUrl, 'success')
    await who.c.post(`/bookings/${b.id}/cancel-member`, { memberId: partner.id, reason: 'Travelling' })
    const now = await who.c.get(`/bookings/${b.id}`)
    expect(now.total).toBe(now.subtotal - now.itemDiscount - now.planDiscount - now.couponDiscount + now.collectionFee + now.printFee + now.tax)
    expect(now.payments[0].refundedAmount).toBe(b.total - now.total)
    expect(now.total * 2, 'two equal packages split evenly').toBe(b.total)
    expect(now.samples.every((s: any) => s.memberId === who.memberId)).toBe(true)
    expect((await who.c.raw.post(`/bookings/${b.id}/cancel-member`, { memberId: who.memberId, reason: 'Me too' })).body.error.code).toBe('LAST_PERSON')
    await jobsNow()
    expect((await who.c.raw.post(`/bookings/${b.id}/pay`)).body.error.code, 'a part refund never makes it payable again').toBe('ALREADY_PAID')
    await who.c.post(`/bookings/${b.id}/cancel`, { reason: 'Both travelling' })
    expect((await db.payment.findFirstOrThrow({ where: { bookingId: b.id } })).refundedAmount, 'never more than was paid').toBe(b.total)
  })
  it('cancels after collection but not once testing starts, and warns the laboratory off a removed sample', async () => {
    const { who, partner, order } = await couple()
    const b = await who.c.post('/bookings', order)
    await db.booking.update({ where: { id: b.id }, data: { status: 'SAMPLE_COLLECTED' } })
    await db.sample.updateMany({ where: { bookingId: b.id }, data: { status: 'COLLECTED' } })
    await who.c.post(`/bookings/${b.id}/cancel-member`, { memberId: partner.id, reason: 'Changed plans' })
    expect(await db.sample.count({ where: { bookingId: b.id, memberId: partner.id, status: 'REJECTED' } })).toBeGreaterThan(0)
    await lab.post(`/admin/bookings/${b.id}/receive`, { boxTempC: 5 })
    await lab.post(`/admin/bookings/${b.id}/start-testing`)
    expect((await ops.get(`/admin/bookings/${b.id}`)).reports, 'only the person who stayed gets a report').toHaveLength(1)
    expect((await who.c.raw.post(`/bookings/${b.id}/cancel`, { reason: 'Too late' })).body.error.code).toBe('TOO_LATE')
    const { who: w2, order: o2 } = await couple()
    const c = await w2.c.post('/bookings', o2)
    await db.booking.update({ where: { id: c.id }, data: { status: 'SAMPLE_COLLECTED' } })
    await w2.c.post(`/bookings/${c.id}/cancel`, { reason: 'Changed plans' })
    expect(await statusOf(w2.c, c.id)).toBe('CANCELLED')
  })
  it('refunds the difference when a payment lands after someone left', async () => {
    const { who, partner, order } = await couple()
    const b = await who.c.post('/bookings', order)
    const p = await who.c.post(`/bookings/${b.id}/pay`)
    await who.c.post(`/bookings/${b.id}/cancel-member`, { memberId: partner.id, reason: 'Travelling' })
    await payLink(p.checkoutUrl, 'success')
    const now = await who.c.get(`/bookings/${b.id}`)
    expect(now.payments.find((x: any) => x.id === p.paymentId)).toMatchObject({ amount: b.total, refundedAmount: b.total - now.total })
  })
})

describe('promises and notices', () => {
  const titles = async (c: Client) => (await c.get('/notifications')).items.map((n: any) => n.title)
  const runNow = async (type: string, bookingId: string) => {
    const jobs = (await db.job.findMany({ where: { type, status: 'QUEUED' } })).filter((j) => (j.payload as { bookingId?: string }).bookingId === bookingId)
    await db.job.updateMany({ where: { id: { in: jobs.map((j) => j.id) } }, data: { runAt: new Date(0) } })
    await runDueJobs()
  }
  it('names the collector on the day, and says when a report is late', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh'))
    const first = await who.c.get(`/bookings/${b.id}`)
    expect(new Date(first.reportDueAt).getTime()).toBeGreaterThan(new Date(first.scheduledEnd).getTime())
    const [c] = await ops.get(`/admin/bookings/${b.id}/collectors`)
    await ops.post(`/admin/bookings/${b.id}/assign`, { collectorId: c.id })
    await runNow('visit-notice', b.id)
    expect(await titles(who.c)).toContain(`${c.name} will collect your sample`)

    await db.$transaction((tx) => transition(tx, () => {}, b.id, 'COLLECTOR_EN_ROUTE'))
    await db.$transaction((tx) => transition(tx, () => {}, b.id, 'COLLECTOR_ARRIVED'))
    await db.$transaction((tx) => transition(tx, () => {}, b.id, 'SAMPLE_COLLECTED'))
    await runNow('report-late', b.id)
    expect(await titles(who.c)).toContain('Your report needs more time')
    await db.booking.update({ where: { id: b.id }, data: { reportDueAt: new Date(Date.now() - 1000) } })
    expect((await ops.get('/admin/bookings?todo=late')).items.map((x: any) => x.id)).toContain(b.id)
    expect((await ops.get('/admin/dashboard')).attention.late).toBeGreaterThan(0)
  })
  it('sends the notice at 6 am, or the evening before an early visit', () => {
    expect(visitNoticeAt(new Date('2026-12-20T05:30:00Z')).toISOString()).toBe('2026-12-20T00:30:00.000Z')
    expect(visitNoticeAt(new Date('2026-12-20T00:30:00Z')).toISOString()).toBe('2026-12-19T14:30:00.000Z')
  })
  it('charges for a printed copy once and tracks its posting', async () => {
    const who = await newCustomer()
    const plain = await orderFor(who, 'tsh')
    const b = await who.c.post('/bookings', { ...plain, printedCopy: true, expectedTotal: plain.expectedTotal + 10000 })
    expect((await ops.raw.post(`/admin/bookings/${b.id}/print-sent`, { tracking: 'EM123' })).status, 'not before the report is out').toBe(409)
    await db.booking.update({ where: { id: b.id }, data: { status: 'REPORT_READY' } })
    expect((await ops.get('/admin/bookings?todo=print')).items.map((x: any) => x.id)).toContain(b.id)
    await ops.post(`/admin/bookings/${b.id}/print-sent`, { tracking: 'EM123' })
    expect(await who.c.get(`/bookings/${b.id}`)).toMatchObject({ printFee: 10000, printTracking: 'EM123' })
    expect((await ops.raw.post(`/admin/bookings/${b.id}/print-sent`, { tracking: 'EM124' })).status).toBe(409)
  })
  it('lets operations book by phone, for customers only', async () => {
    const who = await newCustomer()
    const order = await orderFor(who, 'tsh')
    expect((await lab.raw.post(`/admin/customers/${who.userId}/bookings`, order)).status).toBe(403)
    const b = await ops.post(`/admin/customers/${who.userId}/bookings`, order)
    expect((await who.c.get(`/bookings/${b.id}`)).history[0].note).toBe('Booked by phone')
    const { id: staffId } = await ops.get('/me')
    expect((await ops.raw.post(`/admin/customers/${staffId}/bookings`, order)).status).toBe(404)
  })
  it('gives a payment link that hides the customer', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh', { paymentMethod: 'ONLINE' }))
    const { url } = await who.c.post(`/bookings/${b.id}/pay-link`)
    expect((await request(app).get(url.replace(/^https?:\/\/[^/]+/, ''))).text).not.toContain(who.phone)
    await payLink(url, 'success')
    expect(await statusOf(who.c, b.id)).toBe('CONFIRMED')
  })
})

describe('ordering', () => {
  it('prices on the server and refuses a stale total', async () => {
    const who = await newCustomer()
    const o = await orderFor(who, 'tsh')
    expect((await who.c.raw.post('/bookings', { ...o, expectedTotal: 1 })).status).toBe(409)
  })
  it('applies coupons by their rules', async () => {
    const who = await newCustomer()
    const pkg = await who.c.get('/catalog/packages/essential-full-body')
    const q = (couponCode?: string, id = pkg.id) => who.c.post('/bookings/quote', { type: 'HOME_COLLECTION', items: [{ kind: 'PACKAGE', id, memberIds: [who.memberId] }], couponCode })
    const base = await q(), off = await q('FIRST20')
    expect(base.total - off.total).toBe(19980)
    const bad = await who.c.raw.post('/bookings/quote', { type: 'HOME_COLLECTION', items: [{ kind: 'PACKAGE', id: pkg.id, memberIds: [who.memberId] }], couponCode: 'NOPE' })
    expect(bad.status >= 400 || bad.body.couponError).toBeTruthy()
  })
  it('never overbooks a slot under parallel orders', async () => {
    const people = await Promise.all(Array.from({ length: 5 }, () => newCustomer()))
    const slot = await freeSlot(people[0]!.c, 4)
    await db.collectionSlot.update({ where: { id: slot.id }, data: { capacity: 2, booked: 0 } })
    const orders = await Promise.all(people.map((p) => orderFor(p, 'tsh', { slotId: slot.id })))
    const results = await Promise.all(people.map((p, i) => p.c.raw.post('/bookings', orders[i]!)))
    expect(results.filter((r) => r.status === 201)).toHaveLength(2)
    expect((await db.collectionSlot.findUniqueOrThrow({ where: { id: slot.id } })).booked).toBe(2)
  })
  it('gives the place back on cancellation', async () => {
    const who = await newCustomer()
    const o = await orderFor(who, 'tsh')
    const before = (await db.collectionSlot.findUniqueOrThrow({ where: { id: o.slotId as string } })).booked
    const b = await who.c.post('/bookings', o)
    await who.c.post(`/bookings/${b.id}/cancel`, { reason: 'Changed my mind' })
    expect((await db.collectionSlot.findUniqueOrThrow({ where: { id: o.slotId as string } })).booked).toBe(before)
    expect((await who.c.raw.post(`/bookings/${b.id}/cancel`, { reason: 'Again' })).status).toBe(409)
  })
})

describe('payments', () => {
  it('confirms only after payment, allows a retry, and refunds on cancel', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'thyroid-profile', { paymentMethod: 'ONLINE' }))
    expect(b.status).toBe('PENDING_PAYMENT')
    const p1 = await who.c.post(`/bookings/${b.id}/pay`)
    await payLink(p1.checkoutUrl, 'fail')
    expect(await statusOf(who.c, b.id)).toBe('PENDING_PAYMENT')
    const p2 = await who.c.post(`/bookings/${b.id}/pay`)
    await payLink(p2.checkoutUrl, 'success')
    await payLink(p2.checkoutUrl, 'success').catch(() => {})
    expect(await who.c.get(`/payments/${p2.paymentId}`)).toMatchObject({ status: 'PAID', provider: 'SANDBOX' })
    expect((await who.c.raw.post(`/bookings/${b.id}/pay`)).status).toBeGreaterThanOrEqual(400)

    await who.c.post(`/bookings/${b.id}/cancel`, { reason: 'Travelling' })
    await jobsNow()
    const pay = await db.payment.findUniqueOrThrow({ where: { id: p2.paymentId }, include: { refunds: true } })
    expect(pay).toMatchObject({ status: 'REFUNDED', refundedAmount: pay.amount })
    expect(pay.refunds[0]!.status).toBe('PROCESSED')
    expect((await admin.raw.post(`/admin/payments/${pay.id}/refund`, { amount: 1, reason: 'Too much' })).status).toBeGreaterThanOrEqual(400)
  })
  it('lets a waiting order switch to cash', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh', { paymentMethod: 'ONLINE' }))
    await who.c.post(`/bookings/${b.id}/pay-cash`)
    expect(await who.c.get(`/bookings/${b.id}`)).toMatchObject({ status: 'CONFIRMED', paymentMethod: 'CASH' })
  })
  it('releases unpaid holds', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh', { paymentMethod: 'ONLINE' }))
    await db.booking.update({ where: { id: b.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } })
    await db.job.updateMany({ where: { type: 'expire-hold', status: 'QUEUED' }, data: { runAt: new Date(0) } })
    await runDueJobs()
    expect(await statusOf(who.c, b.id)).toBe('CANCELLED')
  })
  it('refuses forged gateway webhooks and payment links', async () => {
    expect((await request(app).post('/webhooks/razorpay').set('x-razorpay-signature', 'forged').set('content-type', 'application/json').send('{"event":"payment.captured"}')).status).toBe(401)
    expect((await request(app).get('/pay/abc.def')).status).toBeGreaterThanOrEqual(400)
  })
  it('turns on a plan and uses its discount', async () => {
    const who = await newCustomer()
    const plan = (await who.c.get('/catalog/plans')).find((p: any) => p.slug === 'care-12')
    const { checkoutUrl } = await who.c.post('/subscriptions', { planId: plan.id })
    expect((await who.c.get('/me')).plan).toBeNull()
    await payLink(checkoutUrl, 'success')
    expect((await who.c.get('/me')).plan).toMatchObject({ name: 'Care 12', discountPercent: 12 })
    const t = await who.c.get('/catalog/tests/tsh')
    expect((await who.c.post('/bookings/quote', { type: 'HOME_COLLECTION', items: [{ kind: 'TEST', id: t.id, memberIds: [who.memberId] }] })).planDiscount).toBeGreaterThan(0)
  })
})

describe('scans', () => {
  it('needs a prescription, then books at the centre and takes payment at check-in', async () => {
    const who = await newCustomer()
    const scan = await who.c.get('/catalog/tests/mri-brain')
    const [centre] = await who.c.get(`/catalog/centres?testId=${scan.id}&lat=28.46&lng=77.03`)
    expect(centre.km).toBeLessThan(20)
    const slot = await freeSlot(who.c, 2, `laboratoryId=${centre.id}`)
    const o = await orderFor(who, 'mri-brain', { type: 'CENTRE_VISIT', laboratoryId: centre.id, slotId: slot.id }).catch(() => null)
    const base = { type: 'CENTRE_VISIT', items: [{ kind: 'TEST', id: scan.id, memberIds: [who.memberId] }], laboratoryId: centre.id }
    const quote = await who.c.post('/bookings/quote', base)
    const order = { ...base, slotId: slot.id, paymentMethod: 'CASH', idempotencyKey: `scan-${Date.now()}`, expectedTotal: quote.total }
    expect(o).toBeNull()
    expect((await who.c.raw.post('/bookings', order)).status).toBe(400)
    const up = await request(app).post('/api/v1/prescriptions').set('authorization', `Bearer ${who.c.token}`).attach('file', Buffer.from('%PDF-1.4 demo prescription'), 'rx.pdf')
    expect(up.status).toBe(201)
    const b = await who.c.post('/bookings', { ...order, prescriptionId: up.body.id })
    await lab.post(`/admin/bookings/${b.id}/check-in`)
    expect((await who.c.get(`/bookings/${b.id}`)).paymentStatus).toBe('PAID')
    await lab.post(`/admin/bookings/${b.id}/start-testing`)
    const [r] = (await ops.get(`/admin/bookings/${b.id}`)).reports
    await lab.put(`/admin/reports/${r.id}/results`, { remarks: 'Demo findings text.', results: [] })
    await lab.post(`/admin/reports/${r.id}/submit`)
    await path.post(`/admin/reports/${r.id}/publish`)
    expect((await who.c.get(`/reports/${r.id}`)).remarks).toBe('Demo findings text.')
  })
  it('rejects files that only pretend to be a PDF', async () => {
    const { c } = await newCustomer()
    const r = await request(app).post('/api/v1/prescriptions').set('authorization', `Bearer ${c.token}`).attach('file', Buffer.from('<script>'), { filename: 'a.pdf', contentType: 'application/pdf' })
    expect(r.body.error.code).toBe('FILE_TYPE')
  })
})

it('names the person in the audit log when they sign in', async () => {
  await staffLogin('lab')
  const { items } = await admin.get('/admin/audit?q=auth.login')
  expect(items.some((i: any) => i.actor === 'System')).toBe(false)
})

describe('consultations', () => {
  it('books, pays, blocks a double booking, and shows notes', async () => {
    const a = await newCustomer(), b = await newCustomer()
    const doc = (await a.c.get('/catalog/doctors?q=Asha')).items[0]
    const slot = (await a.c.get(`/consultations/slots?doctorId=${doc.id}&date=${dayFromNow(2)}`)).find((s: any) => s.available)
    const input = (m: string) => ({ doctorId: doc.id, memberId: m, startAt: slot.startAt, reason: 'Talk about my report', shareReports: true })
    const [x, y] = await Promise.all([a.c.raw.post('/consultations', input(a.memberId)), b.c.raw.post('/consultations', input(b.memberId))])
    expect([x.status, y.status].sort()).toEqual([201, 409])
    const [who, c] = x.status === 201 ? [a, x.body] : [b, y.body]
    const { checkoutUrl } = await who.c.post(`/consultations/${c.id}/pay`)
    await payLink(checkoutUrl, 'success')
    expect((await who.c.get(`/consultations/${c.id}`)).status).toBe('SCHEDULED')
    expect((await who.c.raw.post(`/consultations/${c.id}/join`)).body.error.code).toBe('TOO_EARLY')
    await db.consultation.update({ where: { id: c.id }, data: { startAt: new Date(Date.now() - 60_000), endAt: new Date(Date.now() + 20 * 60_000) } })
    const join = await who.c.raw.post(`/consultations/${c.id}/join`)
    expect(join.status, 'no fake video link without a provider').toBe(503)
    expect((await doctor.get(`/doctor/consultations/${c.id}`)).member.fullName).toBe('Test Person')
    await doctor.post(`/doctor/consultations/${c.id}/complete`, { doctorNotes: 'Discussed results.', followUpOn: dayFromNow(30) })
    expect(await who.c.get(`/consultations/${c.id}`)).toMatchObject({ status: 'COMPLETED', doctorNotes: 'Discussed results.' })
  })
})

describe('health tracking', () => {
  it('stores readings, activity and goals, and scores them', async () => {
    const { c, memberId: m } = await newCustomer()
    await c.put(`/health/${m}/height`, { heightCm: 165 })
    await c.post(`/health/${m}/metrics`, { type: 'WEIGHT', value: 60 })
    await c.post(`/health/${m}/metrics`, { type: 'BLOOD_PRESSURE', value: 118, value2: 76 })
    expect((await c.raw.post(`/health/${m}/metrics`, { type: 'BLOOD_PRESSURE', value: 80, value2: 120 })).status).toBe(422)
    await c.put(`/health/${m}/activity`, Array.from({ length: 7 }, (_, i) => ({ date: dayFromNow(-i), steps: 8000 })))
    await c.put(`/health/${m}/lifestyle`, { date: dayFromNow(0), sleepHours: 7.5, waterGlasses: 8, fruitVegServings: 5, tobaccoFree: true, stressLevel: 2 })
    await c.put(`/health/${m}/goals`, { type: 'STEPS', target: 9000 })
    const s = await c.get(`/health/${m}/summary`)
    expect(s.bmi).toBeCloseTo(22, 0)
    expect((await c.get(`/health/${m}/activity?days=7`))).toMatchObject({ target: 9000 })
    const score = await c.get(`/health/${m}/score`)
    expect(score.score).toBeGreaterThan(70)
    expect((await c.raw.put(`/health/${m}/activity`, { date: dayFromNow(2), steps: 1 })).status).toBe(400)
  })
  it('shows trends across reports', async () => {
    const c = await login('9876543210')
    const me = await c.get('/me')
    const trends = await c.get(`/reports/trends?memberId=${me.selfMemberId}`)
    const d = trends.find((t: any) => t.name.startsWith('Vitamin D'))
    expect(d.points.map((p: any) => p.value)).toEqual([14.2, 24.8, 36.5])
    expect(d.isDemo).toBe(true)
  })
})

describe('assistant and support', () => {
  it('keeps a conversation, with a labelled engine', async () => {
    const { c } = await newCustomer()
    const a = await c.post('/wellio', { message: 'Do I need to fast for a lipid profile?' })
    expect(a.message.engine).toBe('rules')
    const b = await c.post('/wellio', { message: 'I have severe chest pain', conversationId: a.conversationId })
    expect(b.message.content).toMatch(/112|108/)
    expect((await c.get(`/wellio/${a.conversationId}`)).messages).toHaveLength(4)
  })
  it('passes a ticket back and forth', async () => {
    const { c } = await newCustomer()
    const t = await c.post('/tickets', { subject: 'Change my slot', category: 'BOOKING', message: 'Please help' })
    await ops.post(`/admin/tickets/${t.id}/messages`, { message: 'Done for you' })
    const got = await c.get(`/tickets/${t.id}`)
    expect(got.messages.map((m: any) => m.fromStaff)).toEqual([false, true])
  })
})

describe('admin', () => {
  it('creates, validates, edits and deletes catalogue rows', async () => {
    const cat = (await admin.get('/admin/catalog/categories')).items[0]
    const p = (await admin.get('/admin/catalog/parameters?limit=3')).items.map((x: any) => x.id)
    const slug = `test-${Date.now()}`
    const body = { slug, name: 'Temp test', aliases: [], description: 'For tests', categoryId: cat.id, modality: null, price: 10000, discountedPrice: 9000, sampleType: 'Blood (serum)', preparation: 'None', fastingHours: 0, turnaroundHours: 24, requiresPrescription: false, popular: false, active: true, parameterIds: p }
    expect((await admin.raw.post('/admin/catalog/tests', { ...body, discountedPrice: 20000 })).status).toBe(422)
    const t = await admin.post('/admin/catalog/tests', body)
    expect(t.parameterIds).toHaveLength(3)
    expect((await admin.raw.post('/admin/catalog/tests', body)).status).toBe(409)
    expect((await admin.raw.patch(`/admin/catalog/tests/${t.id}`, { price: 5000 })).status, 'price below the current discount').toBe(422)
    await admin.patch(`/admin/catalog/tests/${t.id}`, { name: 'Renamed', parameterIds: [p[0]] })
    expect(await new Client().get(`/catalog/tests/${slug}`)).toMatchObject({ name: 'Renamed', parameterCount: 1 })
    await admin.del(`/admin/catalog/tests/${t.id}`)
    expect((await new Client().raw.get(`/catalog/tests/${slug}`)).status).toBe(404)
  })
  it('refuses to delete rows in use', async () => {
    const t = await new Client().get('/catalog/tests/tsh')
    expect((await admin.raw.delete(`/admin/catalog/tests/${t.id}`)).status).toBe(409)
  })
  it('applies role changes at once and protects the top role', async () => {
    const { roles } = await admin.get('/admin/roles')
    const r = roles.find((x: any) => x.key === 'OPS_MANAGER')
    await admin.put(`/admin/roles/${r.id}`, { permissions: r.permissions.filter((p: string) => p !== 'support.manage') })
    expect((await ops.raw.get('/admin/tickets')).status).toBe(403)
    await admin.put(`/admin/roles/${r.id}`, { permissions: r.permissions })
    expect((await ops.raw.get('/admin/tickets')).status).toBe(200)
    expect((await admin.raw.put(`/admin/roles/${roles.find((x: any) => x.key === 'SUPER_ADMIN').id}`, { permissions: [] })).status).toBe(403)
  })
  it('reports dashboard numbers and an append-only audit trail', async () => {
    const d = await admin.get('/admin/dashboard?days=30')
    expect(d.daily).toHaveLength(30)
    expect(d.kpis.bookings.value).toBeGreaterThan(5)
    expect(d.daily.reduce((s: number, x: any) => s + x.revenue, 0)).toBe(d.kpis.revenue.value)
    expect((await admin.get('/admin/audit?q=report.published')).items.length).toBeGreaterThan(0)
    await expect(db.auditLog.deleteMany({})).rejects.toThrow(/append only/)
  })
})

describe('links and jobs', () => {
  it('rejects altered links without echoing them or failing', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh', { paymentMethod: 'ONLINE' }))
    const { checkoutUrl } = await who.c.post(`/bookings/${b.id}/pay`)
    const path = checkoutUrl.replace(/^https?:\/\/[^/]+/, '')
    const r = await request(app).get(`${path}.${encodeURIComponent('"><h1>fake</h1>')}`)
    expect(r.status).toBe(403)
    expect(r.text).not.toContain('<h1>fake')
    expect((await request(app).get('/files/rubbish')).status).toBe(403)
  })
  it('does not run a job before its time', async () => {
    const job = await db.job.create({ data: { type: 'noop', payload: {}, runAt: new Date(Date.now() + 10 * 60_000) } })
    await runDueJobs()
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('QUEUED')
  })
})

describe('privacy', () => {
  it('exports data, then deletes the account after the waiting period', async () => {
    const who = await newCustomer({ email: `d${Date.now()}@example.com` })
    await who.c.post(`/health/${who.memberId}/metrics`, { type: 'WEIGHT', value: 60 })
    const data = await who.c.get('/me/export')
    expect(data.familyMembers[0].metrics).toHaveLength(1)
    expect(JSON.stringify(data)).not.toMatch(/passwordHash|tokenHash/)
    await who.c.post('/me/deletion')
    await runDueJobs()
    expect((await who.c.get('/me')).deletion, 'nothing happens during the waiting period').not.toBeNull()
    await db.dataRequest.updateMany({ where: { userId: who.userId, type: 'DELETE' }, data: { scheduledFor: new Date(0) } })
    await db.job.updateMany({ where: { type: 'delete-account', status: 'QUEUED' }, data: { runAt: new Date(0) } })
    await runDueJobs()
    const u = await db.user.findUniqueOrThrow({ where: { id: who.userId }, include: { profile: true } })
    expect(u).toMatchObject({ status: 'DELETED', phone: null, email: null })
    expect(await db.healthMetric.count({ where: { member: { ownerId: who.userId } } })).toBe(0)
    expect((await who.c.raw.get('/me')).status).toBe(401)
  })
  it('keeps files encrypted at rest', async () => {
    const who = await newCustomer()
    await request(app).post('/api/v1/prescriptions').set('authorization', `Bearer ${who.c.token}`).attach('file', Buffer.from('%PDF-1.4 SECRET-MARKER'), 'rx.pdf')
    const p = await db.prescription.findFirstOrThrow({ where: { userId: who.userId } })
    const fs = await import('node:fs'), path = await import('node:path')
    expect(fs.readFileSync(path.resolve(process.env.STORAGE_DIR!, p.fileKey)).includes('SECRET-MARKER')).toBe(false)
  })
})

describe('live tracking', () => {
  it('moves a simulated collector and labels it', async () => {
    const who = await newCustomer()
    const b = await who.c.post('/bookings', await orderFor(who, 'tsh', { slotId: (await freeSlot(who.c, 6)).id }))
    const pick = (await ops.get(`/admin/bookings/${b.id}/collectors`)).find((x: any) => !x.clash)
    await ops.post(`/admin/bookings/${b.id}/assign`, { collectorId: pick.id })
    await db.booking.update({ where: { id: b.id }, data: { status: 'COLLECTOR_EN_ROUTE' } })
    await simulateTick()
    const first = await who.c.get(`/bookings/${b.id}/tracking`)
    await simulateTick()
    const second = await who.c.get(`/bookings/${b.id}/tracking`)
    expect(first.location.simulated).toBe(true)
    expect(second.eta.km).toBeLessThanOrEqual(first.eta.km)
    expect(second.location).not.toMatchObject({ lat: first.location.lat, lng: first.location.lng })
  })
})
