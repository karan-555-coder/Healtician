import crypto from 'node:crypto'
import { CONSENT_VERSION, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, ROLES, ROLE_LABELS, flagFor, istDateKey, type RoleKey } from '@glocal-health/shared'
import { db, demoMode, hashPassword, readableCode } from '../src/core'
import { createMissing } from '../src/database'
import { activityFromSteps } from '../src/services/health'
import { ensureSlots } from '../src/services/bookings'
import { pickRange, publishReport } from '../src/services/reports'
import { northPincodes } from './north-pincodes'
import * as d from './seed-data'

/** Needed in every environment. Safe to run again: it never overwrites edited roles. */
const seedAccess = async () => {
  for (const [key, description] of Object.entries(PERMISSIONS)) await db.permission.upsert({ where: { key }, create: { key, description }, update: { description } })
  const perms = await db.permission.findMany()
  for (const key of ROLES) {
    if (await db.role.findUnique({ where: { key } })) continue
    await db.role.create({ data: { key, name: ROLE_LABELS[key], permissions: { create: DEFAULT_ROLE_PERMISSIONS[key].map((k) => ({ permissionId: perms.find((p) => p.key === k)!.id })) } } })
  }
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase(), password = process.env.BOOTSTRAP_ADMIN_PASSWORD
  if (email && password && !(await db.user.findUnique({ where: { email } }))) {
    if (password.length < 12) throw new Error('BOOTSTRAP_ADMIN_PASSWORD needs at least 12 characters')
    await staff('SUPER_ADMIN', 'Super Admin', email, null, password)
    console.log(`Created super admin ${email}`)
  }
}

const roleId = async (key: RoleKey) => (await db.role.findUniqueOrThrow({ where: { key } })).id
const staff = async (role: RoleKey, fullName: string, email: string, phone: string | null, password: string) =>
  db.user.create({ data: { email, phone, passwordHash: await hashPassword(password), roleId: await roleId(role), referralCode: readableCode(7), profile: { create: { fullName } } } })

const DAY = 86400_000
const date = (key: string) => new Date(`${key}T00:00:00.000Z`)
/** Deterministic noise, so every developer sees the same demo. */
let seed = 42
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp

const seedCatalogue = async () => {
  await db.parameter.createMany({ data: d.parameters.map(([code, name, group, unit, decimals, , description]) => ({ code, name, group, unit, decimals, description })) })
  const params = new Map((await db.parameter.findMany()).map((p) => [p.code, p.id]))
  await db.referenceRange.createMany({
    data: d.parameters.flatMap(([code, , , , , r]) =>
      Array.isArray(r)
        ? [{ parameterId: params.get(code)!, low: r[0], high: r[1] }]
        : [{ parameterId: params.get(code)!, gender: 'MALE' as const, low: r.M[0], high: r.M[1] }, { parameterId: params.get(code)!, gender: 'FEMALE' as const, low: r.F[0], high: r.F[1] }],
    ),
  })
  await db.testCategory.createMany({ data: d.categories.map(([slug, name, kind, icon, color, description], sortOrder) => ({ slug, name, kind, icon, color, description, sortOrder })) })
  const cats = new Map((await db.testCategory.findMany()).map((c) => [c.slug, c.id]))
  const link = (codes: string[]) => ({ create: [...new Set(codes)].map((c) => ({ parameterId: params.get(c)! })) })
  const fasting = (h: number) => (h ? `Do not eat or drink anything except plain water for ${h} hours before the sample.` : 'No fasting or special preparation is needed.')

  for (const t of d.tests)
    await db.diagnosticTest.create({ data: { slug: t.slug, name: t.name, aliases: t.alias ?? [], description: t.about, categoryId: cats.get(t.cat)!, price: t.mrp * 100, discountedPrice: t.price * 100, sampleType: t.sample ?? 'Blood (serum)', preparation: t.prep ?? fasting(t.fast ?? 0), fastingHours: t.fast ?? 0, turnaroundHours: t.tat ?? 24, popular: !!t.pop, parameters: link(t.params) } })
  for (const p of d.packages) {
    const urine = p.params.includes('UPH')
    await db.testPackage.create({ data: { slug: p.slug, name: p.name, tagline: p.tagline, description: p.about, categoryId: cats.get(p.cat)!, price: p.mrp * 100, discountedPrice: p.price * 100, sampleType: `Blood (serum), Blood (EDTA)${urine ? ', Urine' : ''}`, preparation: fasting(p.slug === 'fever-panel' ? 0 : 10), fastingHours: p.slug === 'fever-panel' ? 0 : 10, turnaroundHours: p.params.length > 45 ? 36 : 24, idealFor: p.ideal, badge: p.badge, popular: p.pop, parameters: link(p.params) } })
  }
  for (const s of d.scans)
    await db.diagnosticTest.create({ data: { slug: s.slug, name: s.name, aliases: s.alias ?? [], description: s.about, categoryId: cats.get('imaging')!, modality: s.mod, price: s.mrp * 100, discountedPrice: s.price * 100, sampleType: 'None', preparation: s.prep, turnaroundHours: 24, requiresPrescription: s.rx, popular: !!s.pop } })

  const scans = await db.diagnosticTest.findMany({ where: { modality: { not: null } } })
  const labs = new Map<string, { id: string; lat: number; lng: number }>()
  for (const [n, { key, pins, ...l }] of d.labs.entries()) {
    const lab = await db.laboratory.create({
      data: {
        ...l, phone: '1800 000 0000', accreditation: null,
        serviceAreas: { create: pins.map((pincode) => ({ pincode, city: pincode.startsWith('1100') ? 'New Delhi' : pincode.startsWith('2013') ? 'Noida' : l.city })) },
        // Smaller centres do not run every machine.
        services: { create: l.kind === 'IMAGING' ? scans.filter((s) => n !== 4 || s.modality !== 'MRI').map((s) => ({ testId: s.id, price: Math.round((s.discountedPrice * (1 + (n - 4) * 0.04)) / 5000) * 5000 })) : [] },
      },
    })
    labs.set(key, lab)
  }

  const now = Date.now()
  await db.coupon.createMany({ data: d.coupons.map((c) => ({ ...c, startsAt: new Date(now - DAY), endsAt: new Date(now + 180 * DAY) })) })
  await db.offer.createMany({ data: d.offers.map((o, sortOrder) => ({ ...o, sortOrder, startsAt: new Date(now - DAY), endsAt: new Date(now + 180 * DAY) })) })
  await db.subscriptionPlan.createMany({ data: d.plans })
  await db.articleCategory.createMany({ data: d.articleCategories.map(([slug, name]) => ({ slug, name })) })
  const ac = new Map((await db.articleCategory.findMany()).map((c) => [c.slug, c.id]))
  await db.article.createMany({ data: d.articles.map((a, i) => ({ slug: a.slug, title: a.title, summary: a.summary, body: a.body, categoryId: ac.get(a.cat)!, author: 'Glocal Health editorial team', theme: a.theme, icon: a.icon, readMinutes: a.min, status: 'PUBLISHED' as const, publishedAt: new Date(now - i * 5 * DAY) })) })
  for (const [i, x] of d.doctors.entries())
    await db.doctor.create({
      data: {
        name: x.name, kind: x.kind, specialization: x.specialization, qualification: x.qualification, registrationNo: `DEMO-${1001 + i}`, experienceYears: x.years, languages: [...x.langs], fee: x.fee * 100, bio: x.bio, isDemo: true,
        availability: { create: [1, 2, 3, 4, 5, 6, 0].flatMap((weekday) => [{ weekday, startMinute: 9 * 60 + (i % 3) * 30, endMinute: 13 * 60, slotMinutes: 20 }, ...(weekday === 0 ? [] : [{ weekday, startMinute: 17 * 60, endMinute: 20 * 60 + 40, slotMinutes: 20 }])]) },
      },
    })
  return labs
}

/** Added after the first demo data, so it also reaches a database that was seeded earlier. */
const seedPathologist = async () => {
  const email = 'pathologist@demo.healthician.example'
  if (!(await db.user.findUnique({ where: { email } }))) await staff('PATHOLOGIST', 'Dr. Meenal Joshi (demo)', email, '9000000007', process.env.DEMO_PASSWORD ?? 'Demo-Pass-2026!')
}

const FIRST = ['Amit', 'Pooja', 'Rahul', 'Neha', 'Sandeep', 'Kiran', 'Vikas', 'Anjali', 'Deepak', 'Ritu', 'Naveen', 'Kavita', 'Sachin', 'Rekha', 'Mohit', 'Seema', 'Ajay', 'Babita', 'Imran', 'Shabnam', 'Gurpreet', 'Harleen', 'Tarun']
const LAST = ['Yadav', 'Sharma', 'Verma', 'Singh', 'Khan', 'Chauhan', 'Gupta', 'Malik', 'Dahiya', 'Saini', 'Rana', 'Kaur', 'Mishra', 'Tanwar', 'Joshi', 'Ahmed', 'Bansal', 'Rawat', 'Hooda']
/**
 * One demo phlebotomist for every pincode in Delhi, Noida, Ghaziabad and Haryana. The people are invented and say so.
 * Their phone is 9000 followed by the pincode. Safe to run again: it only fills pincodes nobody covers.
 */
const seedNorthCrew = async () => {
  const lab = await db.laboratory.findFirst({ where: { name: { in: ['Glocal Health Lab, Gurugram', 'Glocal Health Lab, Gurugram'] } } })
  if (!lab) return
  const all = Object.entries(northPincodes).flatMap(([city, pins]) => pins.split(' ').map((pincode) => ({ pincode, city, laboratoryId: lab.id })))
  await createMissing(db, 'serviceArea', all, { pincode: { in: all.map((a) => a.pincode) } }, (a) => a.pincode)
  for (const [city, pins] of Object.entries(northPincodes)) await db.serviceArea.updateMany({ where: { laboratoryId: lab.id, pincode: { in: pins.split(' ') } }, data: { city } })

  // The two sign-ins in the guide cover the demo customer's addresses.
  for (const [phone, pincode] of [['9000000011', '122011'], ['9000000012', '122002']] as const) {
    const c = await db.sampleCollector.findFirst({ where: { user: { phone }, laboratoryId: lab.id, areas: { none: {} } } })
    if (c) await db.collectorArea.create({ data: { collectorId: c.id, pincode } })
  }
  const open = new Set((await db.serviceArea.findMany({ where: { laboratoryId: lab.id, collectors: { none: {} } } })).map((a) => a.pincode))
  const role = await roleId('COLLECTOR')
  let added = 0
  for (const [i, { pincode }] of all.entries()) {
    const phone = `9000${pincode}`, email = `phlebo.${pincode}@demo.healthician.example`
    if (!open.has(pincode) || (await db.user.findFirst({ where: { OR: [{ phone }, { email }] } }))) continue
    await db.user.create({
      data: {
        phone, email, roleId: role, referralCode: readableCode(7), profile: { create: { fullName: `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]} (demo)` } },
        collector: { create: { employeeCode: `PHL-${pincode}`, laboratoryId: lab.id, vehicle: 'Two-wheeler', certification: 'Certified phlebotomist (demo)', online: true, areas: { create: { pincode } } } },
      },
    })
    added++
  }
  if (!added) return
  // Slots that already exist were sized for a smaller team.
  const capacity = (await db.sampleCollector.count({ where: { laboratoryId: lab.id, active: true } })) * 2
  await db.collectionSlot.updateMany({ where: { laboratoryId: lab.id, startAt: { gt: new Date() }, capacity: { lt: capacity } }, data: { capacity } })
  console.log(`Added ${added} demo phlebotomists for ${all.length} pincodes.`)
}

/** Past reports with a believable story: vitamin D recovers while LDL creeps up. */
const demoReport = async (memberId: string, laboratoryId: string, pkgSlug: string, monthsAgo: number, tweak: Record<string, number>) => {
  const [member, pkg] = await Promise.all([
    db.familyMember.findUniqueOrThrow({ where: { id: memberId } }),
    db.testPackage.findUniqueOrThrow({ where: { slug: pkgSlug }, include: { parameters: { include: { parameter: { include: { referenceRanges: true } } } } } }),
  ])
  const collectedAt = new Date(Date.now() - monthsAgo * 30 * DAY - 6 * 3600_000)
  const r = await db.labReport.create({
    data: {
      code: `RPT${readableCode(8)}`, memberId, laboratoryId, title: pkg.name, isDemo: true, collectedAt, verificationCode: readableCode(12), signedBy: 'Dr. Demo Pathologist (demo)',
      remarks: 'Sample report generated for demonstration.',
      parameters: {
        create: pkg.parameters.map(({ parameter: p }) => p).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)).map((p, sortOrder) => {
          const ref = pickRange(p.referenceRanges, member.gender, 35)
          const lo = ref?.low ?? (ref?.high ?? 100) * 0.45, hi = ref?.high ?? (ref?.low ?? 50) * 1.5
          const value = tweak[p.code] ?? round(lo + (hi - lo) * (0.3 + rand() * 0.4), p.decimals)
          return { parameterId: p.id, name: p.name, group: p.group, unit: p.unit, value, refLow: ref?.low, refHigh: ref?.high, flag: flagFor(value, ref?.low, ref?.high), sortOrder }
        }),
      },
    },
  })
  await publishReport(r.id, null)
  await db.labReport.update({ where: { id: r.id }, data: { publishedAt: new Date(collectedAt.getTime() + DAY) } })
}

const seedDemo = async () => {
  const labs = await seedCatalogue()
  const password = process.env.DEMO_PASSWORD ?? 'Demo-Pass-2026!'
  await staff('SUPER_ADMIN', 'Kavya Nair', 'admin@demo.healthician.example', '9000000001', password)
  await staff('ADMIN', 'Imran Qureshi', 'manager@demo.healthician.example', '9000000002', password)
  await staff('OPS_MANAGER', 'Pooja Saini', 'ops@demo.healthician.example', '9000000003', password)
  await staff('LAB_MANAGER', 'Dr. Suresh Pillai', 'lab@demo.healthician.example', '9000000004', password)
  const doc = await staff('DOCTOR', 'Dr. Asha Menon', 'doctor@demo.healthician.example', '9000000005', password)
  await db.doctor.updateMany({ where: { name: 'Dr. Asha Menon' }, data: { userId: doc.id } })
  const diet = await staff('DOCTOR', 'Neha Kulkarni', 'diet@demo.healthician.example', '9000000006', password)
  await db.doctor.updateMany({ where: { name: 'Neha Kulkarni' }, data: { userId: diet.id } })
  const crew = [['Ravi Kumar', '9000000011', 'GGN'], ['Sunita Devi', '9000000012', 'GGN'], ['Manoj Gowda', '9000000013', 'BLR'], ['Priya Shetty', '9000000014', 'MUM']] as const
  const collectors: string[] = []
  for (const [i, [name, phone, lab]] of crew.entries()) {
    const u = await staff('COLLECTOR', name, `collector${i + 1}@demo.healthician.example`, phone, password)
    collectors.push((await db.sampleCollector.create({ data: { userId: u.id, employeeCode: `COL-${101 + i}`, laboratoryId: labs.get(lab)!.id, vehicle: ['Scooter, HR 26 AB 1234', 'Scooter, HR 26 CD 5678', 'Bike, KA 03 EF 4321', 'Scooter, MH 02 GH 8765'][i], certification: 'Certified phlebotomist (demo)', online: true } })).id)
  }
  await ensureSlots()

  // The demo customer.
  const u = await db.user.create({
    data: {
      phone: '9876543210', email: 'ananya@demo.healthician.example', emailVerifiedAt: new Date(), roleId: await roleId('CUSTOMER'), referralCode: 'ANANYA7',
      profile: { create: { fullName: 'Ananya Sharma', gender: 'FEMALE', dateOfBirth: date('1991-04-18'), city: 'Gurugram', lat: 28.4595, lng: 77.0266 } },
      consents: { create: (['HEALTH_DATA', 'AI_ANALYSIS', 'MARKETING'] as const).map((purpose) => ({ purpose, granted: true, version: CONSENT_VERSION })) },
      addresses: { create: [{ label: 'Home', line1: 'B-402, Palm Residency', line2: 'Sector 56', landmark: 'Opposite the park', city: 'Gurugram', state: 'Haryana', pincode: '122011', lat: 28.4244, lng: 77.1072, isDefault: true }, { label: 'Work', line1: '7th floor, Tower C, Cyber City', city: 'Gurugram', state: 'Haryana', pincode: '122002', lat: 28.495, lng: 77.0895 }] },
    },
    include: { addresses: true },
  })
  const person = (relation: string, fullName: string, gender: 'MALE' | 'FEMALE', dob: string, heightCm: number, extra: object = {}) => db.familyMember.create({ data: { ownerId: u.id, relation, fullName, gender, dateOfBirth: date(dob), heightCm, ...extra } })
  const self = await person('SELF', 'Ananya Sharma', 'FEMALE', '1991-04-18', 162, { bloodGroup: 'B+' })
  const father = await person('FATHER', 'Rajesh Sharma', 'MALE', '1960-11-02', 171, { bloodGroup: 'O+', conditions: ['High blood pressure'] })
  await person('SON', 'Kabir Sharma', 'MALE', '2018-07-09', 118)

  const lab = labs.get('GGN')!
  await demoReport(self.id, lab.id, 'advanced-full-body', 13, { VITD: 14.2, HB: 11.2, FERR: 9, LDL: 98, CHOL: 178, HBA1C: 5.4, FBS: 91, TSH: 2.8, VITB12: 182 })
  await demoReport(self.id, lab.id, 'advanced-full-body', 7, { VITD: 24.8, HB: 11.8, FERR: 16, LDL: 109, CHOL: 189, HBA1C: 5.5, FBS: 94, TSH: 3.1, VITB12: 246 })
  await demoReport(self.id, lab.id, 'advanced-full-body', 1, { VITD: 36.5, HB: 12.6, FERR: 31, LDL: 124, CHOL: 208, HBA1C: 5.7, FBS: 101, TSH: 3.4, VITB12: 312 })
  await demoReport(father.id, lab.id, 'senior-citizen', 2, { HBA1C: 6.9, FBS: 132, LDL: 88, CREA: 1.2, VITD: 27.1, HB: 13.6 })

  const today = istDateKey()
  const dayKey = (n: number) => new Date(date(today).getTime() - n * DAY)
  await db.healthMetric.createMany({
    data: Array.from({ length: 12 }, (_, i) => {
      const at = new Date(Date.now() - (11 - i) * 7 * DAY - 3600_000)
      return [
        { memberId: self.id, type: 'WEIGHT' as const, value: round(66.4 - i * 0.35 + rand() * 0.5, 1), measuredAt: at, source: 'DEMO' as const },
        { memberId: self.id, type: 'BLOOD_PRESSURE' as const, value: Math.round(124 - i * 0.5 + rand() * 4), value2: Math.round(82 - i * 0.3 + rand() * 3), measuredAt: at, source: 'DEMO' as const },
        ...(i % 2 ? [{ memberId: self.id, type: 'BLOOD_SUGAR_FASTING' as const, value: Math.round(96 + rand() * 8), measuredAt: at, source: 'DEMO' as const }] : []),
      ]
    }).flat(),
  })
  await db.dailyActivity.createMany({ data: Array.from({ length: 60 }, (_, i) => { const steps = Math.round(4200 + rand() * 5200 + (i % 7 === 0 ? -1500 : 0)); return { memberId: self.id, date: dayKey(i + 1), steps, source: 'DEMO' as const, ...activityFromSteps(steps, 162, 62) } }) })
  await db.lifestyleLog.createMany({ data: Array.from({ length: 14 }, (_, i) => ({ memberId: self.id, date: dayKey(i + 1), sleepHours: round(6.2 + rand() * 1.6, 1), waterGlasses: 5 + Math.round(rand() * 4), fruitVegServings: 2 + Math.round(rand() * 2), tobaccoFree: true, stressLevel: 2 + Math.round(rand() * 2), source: 'DEMO' as const })) })
  await db.healthGoal.createMany({ data: [{ memberId: self.id, type: 'WEIGHT', startValue: 66.4, target: 60 }, { memberId: self.id, type: 'STEPS', target: 8000 }] })

  // A visit in progress, so live tracking has something to show.
  const pkg = await db.testPackage.findUniqueOrThrow({ where: { slug: 'essential-full-body' } })
  const home = u.addresses.find((a) => a.label === 'Home')!
  const slot = await db.collectionSlot.findFirstOrThrow({ where: { laboratoryId: lab.id, endAt: { gt: new Date() } }, orderBy: { startAt: 'asc' } })
  await db.collectionSlot.update({ where: { id: slot.id }, data: { booked: { increment: 1 } } })
  const steps = ['CONFIRMED', 'COLLECTOR_ASSIGNED', 'COLLECTOR_EN_ROUTE'] as const
  await db.booking.create({
    data: {
      code: `HC${readableCode(8)}`, userId: u.id, type: 'HOME_COLLECTION', status: 'COLLECTOR_EN_ROUTE', laboratoryId: lab.id, slotId: slot.id, scheduledStart: slot.startAt, scheduledEnd: slot.endAt,
      addressId: home.id, destLat: home.lat, destLng: home.lng, addressSnapshot: { label: home.label, line1: home.line1, line2: home.line2, landmark: home.landmark, city: home.city, state: home.state, pincode: home.pincode },
      subtotal: pkg.price, itemDiscount: pkg.price - pkg.discountedPrice, total: pkg.discountedPrice, paymentMethod: 'CASH', collectionCode: '4821', idempotencyKey: crypto.randomUUID(),
      items: { create: { memberId: father.id, packageId: pkg.id, name: pkg.name, mrp: pkg.price, price: pkg.discountedPrice } },
      samples: { create: ['Blood (serum)', 'Blood (EDTA)'].map((sampleType) => ({ memberId: father.id, laboratoryId: lab.id, sampleType })) },
      history: { create: steps.map((status, i) => ({ status, createdAt: new Date(Date.now() - (3 - i) * 20 * 60_000) })) },
      assignments: { create: { collectorId: collectors[0]!, status: 'ACCEPTED', acceptedAt: new Date() } },
    },
  })
  await db.notification.create({ data: { userId: u.id, type: 'BOOKING', title: 'Your collector is on the way', body: 'Follow them live on the map.', link: '/track' } })
  await db.reminder.create({ data: { userId: u.id, title: 'Evening walk', minuteOfDay: 19 * 60, weekdays: [1, 2, 3, 4, 5] } })
  console.log(`Demo data ready.\n  App:       9876543210 (code shown on screen)\n  Collector: 9000000011 (code shown on screen)\n  Admin web: admin@demo.healthician.example / ${password}`)
}

await seedAccess()
if (demoMode && process.env.SEED_DEMO !== 'false') {
  if (await db.testCategory.count()) console.log('Catalogue already present, demo data skipped.')
  else await seedDemo()
  await seedPathologist()
  await seedNorthCrew()
}
await db.$disconnect()
