import { Router } from 'express'
import { z } from 'zod'
import { dateKey, haversineKm, pincodeSchema } from '@glocal-health/shared'
import { badRequest, cache, db, h, id, must, page, q } from '../core'
import type { Prisma } from '../generated/prisma/client'
import { labForPincode, listSlots } from '../services/bookings'

/** Public catalogue. Cached, and invalidated as a whole when an admin edits it. */
export const catalogRoutes = Router()
const cached = async <T>(key: string, load: () => Promise<T>) => cache.wrap(`cat:${await cache.version('catalog')}:${key}`, 300, load)

const paramSelect = { select: { parameter: { select: { id: true, code: true, name: true, group: true } } } }
const testInclude = { category: { select: { slug: true, name: true, color: true, icon: true } }, _count: { select: { parameters: true } } } satisfies Prisma.DiagnosticTestInclude
const pkgInclude = testInclude satisfies Prisma.TestPackageInclude

type TestRow = Prisma.DiagnosticTestGetPayload<{ include: typeof testInclude }>
type PkgRow = Prisma.TestPackageGetPayload<{ include: typeof pkgInclude }>
const card = (kind: 'TEST' | 'PACKAGE') => ({ _count, ...r }: TestRow | PkgRow) => ({ kind, ...r, parameterCount: _count.parameters })
const testCard = (t: TestRow) => card('TEST')(t)
const pkgCard = (p: PkgRow) => card('PACKAGE')(p)

catalogRoutes.get('/categories', h(() => cached('categories', () =>
  db.testCategory.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, include: { _count: { select: { tests: { where: { active: true } }, packages: { where: { active: true } } } } } }))))

const SORTS = { popular: [{ popular: 'desc' }, { name: 'asc' }], price_asc: [{ discountedPrice: 'asc' }], price_desc: [{ discountedPrice: 'desc' }], name: [{ name: 'asc' }] } as const
const listQuery = z.object({
  sort: z.enum(['popular', 'price_asc', 'price_desc', 'name']).default('popular'),
  kind: z.enum(['ALL', 'TEST', 'PACKAGE']).default('ALL'),
  category: z.string().max(80).optional(),
  modality: z.enum(['XRAY', 'MRI', 'CT', 'ULTRASOUND']).optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  noFasting: z.enum(['true', 'false']).optional(),
})
catalogRoutes.get('/search', h(async (req) => {
  const f = listQuery.parse(req.query)
  const { page: p, limit } = page(req, 50)
  const text = q(req, 'q')
  return cached(`search:${JSON.stringify([f, p, limit, text?.toLowerCase()])}`, async () => {
    const has = (field: string) => ({ [field]: { contains: text, mode: 'insensitive' as const } })
    const common = {
      active: true,
      ...(f.category && { category: { slug: f.category } }),
      ...(f.maxPrice && { discountedPrice: { lte: f.maxPrice } }),
      ...(f.noFasting === 'true' && { fastingHours: 0 }),
    }
    const byParam = { parameters: { some: { parameter: has('name') } } }
    const testWhere: Prisma.DiagnosticTestWhereInput = {
      ...common, modality: f.modality ?? null,
      ...(text && { OR: [has('name'), { category: has('name') }, byParam, { aliases: { hasSome: [text, text.toUpperCase(), text.toLowerCase(), text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()] } }] }),
    }
    if (text && !f.modality) delete testWhere.modality // A text search should find scans too.
    const pkgWhere: Prisma.TestPackageWhereInput = { ...common, ...(text && { OR: [has('name'), has('tagline'), { category: has('name') }, byParam] }) }
    const wantTests = f.kind !== 'PACKAGE', wantPkgs = f.kind !== 'TEST' && !f.modality
    const orderBy = [...SORTS[f.sort]] as Prisma.DiagnosticTestOrderByWithRelationInput[]
    // Merge two sorted lists: fetching the first page*limit of each is enough to be exact.
    const take = p * limit
    const [tests, pkgs, nt, np] = await Promise.all([
      wantTests ? db.diagnosticTest.findMany({ where: testWhere, include: testInclude, orderBy, take }) : [],
      wantPkgs ? db.testPackage.findMany({ where: pkgWhere, include: pkgInclude, orderBy: orderBy as Prisma.TestPackageOrderByWithRelationInput[], take }) : [],
      wantTests ? db.diagnosticTest.count({ where: testWhere }) : 0,
      wantPkgs ? db.testPackage.count({ where: pkgWhere }) : 0,
    ])
    const key = { popular: (a: any, b: any) => Number(b.popular) - Number(a.popular) || a.name.localeCompare(b.name), price_asc: (a: any, b: any) => a.discountedPrice - b.discountedPrice, price_desc: (a: any, b: any) => b.discountedPrice - a.discountedPrice, name: (a: any, b: any) => a.name.localeCompare(b.name) }[f.sort]
    const items = [...pkgs.map(pkgCard), ...tests.map(testCard)].sort(key).slice((p - 1) * limit, take)
    return { items, total: nt + np, page: p, hasMore: take < nt + np }
  })
}))

catalogRoutes.get('/tests/:slug', h((req) => cached(`test:${req.params.slug}`, async () => {
  const t = must(await db.diagnosticTest.findFirst({ where: { slug: String(req.params.slug), active: true }, include: { ...testInclude, parameters: paramSelect } }), 'Test')
  const [related, inPackages] = await Promise.all([
    db.diagnosticTest.findMany({ where: { categoryId: t.categoryId, active: true, id: { not: t.id }, modality: t.modality }, include: testInclude, take: 6, orderBy: { popular: 'desc' } }),
    t.parameters.length ? db.testPackage.findMany({ where: { active: true, AND: t.parameters.slice(0, 5).map((p) => ({ parameters: { some: { parameterId: p.parameter.id } } })) }, include: pkgInclude, take: 4, orderBy: { discountedPrice: 'asc' } }) : [],
  ])
  return { ...testCard(t), parameters: t.parameters.map((p) => p.parameter), related: related.map(testCard), packages: inPackages.map(pkgCard) }
})))
catalogRoutes.get('/packages/:slug', h((req) => cached(`pkg:${req.params.slug}`, async () => {
  const p = must(await db.testPackage.findFirst({ where: { slug: String(req.params.slug), active: true }, include: { ...pkgInclude, parameters: paramSelect } }), 'Package')
  const related = await db.testPackage.findMany({ where: { active: true, id: { not: p.id } }, include: pkgInclude, take: 6, orderBy: [{ popular: 'desc' }, { discountedPrice: 'asc' }] })
  return { ...pkgCard(p), parameters: p.parameters.map((x) => x.parameter), related: related.map(pkgCard), packages: [] }
})))

catalogRoutes.get('/compare', h(async (req) => {
  const ids = z.array(z.uuid()).min(2, 'Choose at least two packages').max(3, 'Compare up to three packages').parse(String(req.query.ids ?? '').split(','))
  const rows = await db.testPackage.findMany({ where: { id: { in: ids }, active: true }, include: { ...pkgInclude, parameters: paramSelect } })
  const packages = ids.flatMap((i) => rows.filter((r) => r.id === i))
  const params = new Map(packages.flatMap((p) => p.parameters.map((x) => [x.parameter.id, x.parameter] as const)))
  return {
    packages: packages.map(({ parameters: _, ...p }) => pkgCard(p)),
    rows: [...params.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)).map((p) => ({ ...p, included: packages.map((k) => k.parameters.some((x) => x.parameter.id === p.id)) })),
  }
}))

catalogRoutes.get('/home', h(() => cached('home', async () => {
  const now = new Date()
  const [offers, categories, packages, tests, scans, articles, doctors] = await Promise.all([
    db.offer.findMany({ where: { active: true, startsAt: { lte: now }, endsAt: { gt: now } }, orderBy: { sortOrder: 'asc' } }),
    db.testCategory.findMany({ where: { active: true, kind: 'PATHOLOGY' }, orderBy: { sortOrder: 'asc' } }),
    db.testPackage.findMany({ where: { active: true, popular: true }, include: pkgInclude, orderBy: { discountedPrice: 'asc' }, take: 8 }),
    db.diagnosticTest.findMany({ where: { active: true, popular: true, modality: null }, include: testInclude, orderBy: { name: 'asc' }, take: 8 }),
    db.diagnosticTest.groupBy({ by: ['modality'], where: { active: true, modality: { not: null } }, _min: { discountedPrice: true } }),
    db.article.findMany({ where: { status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, take: 5, select: articleCard }),
    db.doctor.findMany({ where: { active: true }, orderBy: { rating: 'desc' }, take: 6, select: { id: true, name: true, kind: true, specialization: true, fee: true, experienceYears: true, rating: true, ratingCount: true, isDemo: true } }),
  ])
  return { offers, categories, packages: packages.map(pkgCard), tests: tests.map(testCard), scans: scans.map((s) => ({ modality: s.modality!, from: s._min.discountedPrice! })), articles, doctors }
})))

// ───────────── Availability ─────────────

catalogRoutes.get('/serviceability/:pincode', h(async (req) => {
  const pincode = pincodeSchema.parse(req.params.pincode)
  const lab = await labForPincode(pincode)
  return { pincode, serviceable: !!lab, laboratoryId: lab?.id ?? null, city: lab?.city ?? null }
}))
catalogRoutes.get('/slots', h(async (req) => {
  const v = z.object({ date: dateKey, pincode: pincodeSchema.optional(), laboratoryId: z.uuid().optional() }).parse(req.query)
  const labId = v.laboratoryId ?? (v.pincode ? (await labForPincode(v.pincode))?.id : undefined)
  if (!labId) throw badRequest(v.pincode ? `We do not collect samples in ${v.pincode} yet` : 'Choose an address or a centre', 'NOT_SERVICEABLE')
  return listSlots(labId, v.date)
}))
catalogRoutes.get('/centres', h(async (req) => {
  const v = z.object({ testId: z.uuid().optional(), city: z.string().max(80).optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional() }).parse(req.query)
  const rows = await db.laboratory.findMany({
    where: { kind: 'IMAGING', active: true, ...(v.city && { city: { equals: v.city, mode: 'insensitive' } }), ...(v.testId && { services: { some: { testId: v.testId } } }) },
    include: { services: { where: v.testId ? { testId: v.testId } : { test: { active: true } }, include: { test: { select: { id: true, slug: true, name: true, modality: true } } } } },
  })
  return rows
    .map(({ services, ...l }) => ({ ...l, price: v.testId ? services[0]!.price : null, services: services.map((s) => ({ ...s.test, price: s.price })), km: v.lat != null && v.lng != null ? Math.round(haversineKm({ lat: v.lat, lng: v.lng }, l) * 10) / 10 : null }))
    .sort((a, b) => (a.km ?? 0) - (b.km ?? 0) || a.name.localeCompare(b.name))
}))
catalogRoutes.get('/cities', h(() => cached('cities', async () =>
  (await db.laboratory.findMany({ where: { active: true }, distinct: ['city'], select: { city: true, lat: true, lng: true }, orderBy: { city: 'asc' } })))))
catalogRoutes.get('/plans', h(() => db.subscriptionPlan.findMany({ where: { active: true }, orderBy: { months: 'asc' } })))

// ───────────── Articles (public part) ─────────────

const articleCard = { id: true, slug: true, title: true, summary: true, author: true, theme: true, icon: true, readMinutes: true, publishedAt: true, category: { select: { slug: true, name: true } } } satisfies Prisma.ArticleSelect
export { articleCard }
catalogRoutes.get('/articles', h(async (req) => {
  const { page: p, limit } = page(req, 50)
  const text = q(req, 'q'), category = q(req, 'category')
  const where: Prisma.ArticleWhereInput = { status: 'PUBLISHED', ...(category && { category: { slug: category } }), ...(text && { OR: ['title', 'summary', 'body'].map((f) => ({ [f]: { contains: text, mode: 'insensitive' } })) }) }
  const [items, total, categories] = await Promise.all([
    db.article.findMany({ where, select: articleCard, orderBy: { publishedAt: 'desc' }, skip: (p - 1) * limit, take: limit }),
    db.article.count({ where }),
    db.articleCategory.findMany({ where: { articles: { some: { status: 'PUBLISHED' } } }, orderBy: { name: 'asc' } }),
  ])
  return { items, total, page: p, hasMore: p * limit < total, categories }
}))
catalogRoutes.get('/articles/:slug', h(async (req) => {
  const a = must(await db.article.findFirst({ where: { slug: String(req.params.slug), status: 'PUBLISHED' }, select: { ...articleCard, body: true, updatedAt: true, categoryId: true } }), 'Article')
  const related = await db.article.findMany({ where: { status: 'PUBLISHED', categoryId: a.categoryId, id: { not: a.id } }, select: articleCard, take: 3, orderBy: { publishedAt: 'desc' } })
  return { ...a, related }
}))

// ───────────── Doctors (public part) ─────────────

catalogRoutes.get('/doctors', h(async (req) => {
  const f = z.object({ kind: z.enum(['DOCTOR', 'DIETITIAN']).optional(), specialization: z.string().max(80).optional() }).parse(req.query)
  const text = q(req, 'q')
  const [items, specs] = await Promise.all([
    db.doctor.findMany({ where: { active: true, kind: f.kind, specialization: f.specialization, ...(text && { OR: [{ name: { contains: text, mode: 'insensitive' } }, { specialization: { contains: text, mode: 'insensitive' } }] }) }, orderBy: [{ rating: 'desc' }, { name: 'asc' }], omit: { userId: true } }),
    db.doctor.findMany({ where: { active: true, kind: f.kind }, distinct: ['specialization'], select: { specialization: true }, orderBy: { specialization: 'asc' } }),
  ])
  return { items, specializations: specs.map((s) => s.specialization) }
}))
catalogRoutes.get('/doctors/:id', h(async (req) => must(await db.doctor.findFirst({ where: { id: id(req), active: true }, omit: { userId: true }, include: { availability: { select: { weekday: true, startMinute: true, endMinute: true } } } }), 'Doctor')))
