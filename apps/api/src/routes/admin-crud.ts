import { Router, type Request } from 'express'
import { adminRefinements, adminSchemas, type AdminResource, type PermissionKey } from '@glocal-health/shared'
import { allow } from '../auth'
import { AppError, audit, cache, db, h, id, must, mustExist, page, q, type Tx } from '../core'
import { createMissing } from '../database'
import { ensureSlots } from '../services/bookings'

/**
 * One implementation of list/read/create/update/delete for catalogue-style
 * data. Each entry says which model, which permission, and how its nested rows
 * are written. Workflows (bookings, reports, refunds) are not handled here.
 */
interface Resource {
  model: string
  permission: PermissionKey
  search: string[]
  orderBy: object | object[]
  include?: object
  filters?: string[]
  /** Splits nested fields out of the payload and writes them in the same transaction. */
  nested?: (tx: Tx, rowId: string, body: any) => Promise<void>
  nestedKeys?: string[]
  shape?: (row: any) => any
  dates?: string[]
  fixed?: object
  after?: () => Promise<unknown>
}
const ids = (rows: { parameterId: string }[]) => rows.map((r) => r.parameterId)

const resources: Record<AdminResource, Resource> = {
  categories: { model: 'testCategory', permission: 'catalog.manage', search: ['name', 'slug'], orderBy: { sortOrder: 'asc' }, filters: ['kind'] },
  tests: {
    model: 'diagnosticTest', permission: 'catalog.manage', search: ['name', 'slug'], orderBy: { name: 'asc' }, filters: ['categoryId', 'modality'],
    include: { category: { select: { name: true } }, parameters: { select: { parameterId: true } } }, nestedKeys: ['parameterIds'],
    nested: async (tx, testId, b) => {
      if (!b.parameterIds) return
      await tx.testParameter.deleteMany({ where: { testId } })
      await tx.testParameter.createMany({ data: b.parameterIds.map((parameterId: string) => ({ testId, parameterId })) })
    },
    shape: ({ parameters, ...r }) => ({ ...r, parameterIds: ids(parameters) }),
  },
  packages: {
    model: 'testPackage', permission: 'catalog.manage', search: ['name', 'slug'], orderBy: { name: 'asc' }, filters: ['categoryId'],
    include: { category: { select: { name: true } }, parameters: { select: { parameterId: true } } }, nestedKeys: ['parameterIds'],
    nested: async (tx, packageId, b) => {
      if (!b.parameterIds) return
      await tx.packageParameter.deleteMany({ where: { packageId } })
      await tx.packageParameter.createMany({ data: b.parameterIds.map((parameterId: string) => ({ packageId, parameterId })) })
    },
    shape: ({ parameters, ...r }) => ({ ...r, parameterIds: ids(parameters) }),
  },
  parameters: {
    model: 'parameter', permission: 'catalog.manage', search: ['name', 'code', 'group'], orderBy: [{ group: 'asc' }, { name: 'asc' }], include: { referenceRanges: true }, nestedKeys: ['ranges'],
    nested: async (tx, parameterId, b) => {
      if (!b.ranges) return
      await tx.referenceRange.deleteMany({ where: { parameterId } })
      await tx.referenceRange.createMany({ data: b.ranges.map((r: object) => ({ ...r, parameterId })) as any })
    },
    shape: ({ referenceRanges, ...r }) => ({ ...r, ranges: referenceRanges }),
  },
  laboratories: {
    model: 'laboratory', permission: 'labs.manage', search: ['name', 'city'], orderBy: { name: 'asc' }, filters: ['kind', 'city'], include: { serviceAreas: { select: { pincode: true } } }, nestedKeys: ['pincodes'],
    nested: async (tx, laboratoryId, b) => {
      if (!b.pincodes) return
      const lab = await tx.laboratory.findUniqueOrThrow({ where: { id: laboratoryId } })
      const pincodes = [...new Set<string>(b.pincodes)]
      // Rows that stay are left alone: they hold the district and the collectors for that pincode.
      await tx.serviceArea.deleteMany({ where: { laboratoryId, pincode: { notIn: pincodes } } })
      await tx.collectorArea.deleteMany({ where: { pincode: { in: pincodes }, collector: { laboratoryId: { not: laboratoryId } } } })
      await tx.serviceArea.updateMany({ where: { pincode: { in: pincodes } }, data: { laboratoryId } })
      await createMissing(tx, 'serviceArea', pincodes.map((pincode) => ({ pincode, city: lab.city, laboratoryId })), { pincode: { in: pincodes } }, (a) => a.pincode)
    },
    shape: ({ serviceAreas, ...r }) => ({ ...r, pincodes: serviceAreas.map((s: { pincode: string }) => s.pincode) }),
    after: () => ensureSlots(),
  },
  coupons: { model: 'coupon', permission: 'marketing.manage', search: ['code', 'title'], orderBy: { endsAt: 'desc' }, dates: ['startsAt', 'endsAt'], fixed: { userId: null } },
  offers: { model: 'offer', permission: 'marketing.manage', search: ['title'], orderBy: { sortOrder: 'asc' }, dates: ['startsAt', 'endsAt'] },
  plans: { model: 'subscriptionPlan', permission: 'marketing.manage', search: ['name'], orderBy: { months: 'asc' } },
  articles: { model: 'article', permission: 'content.manage', search: ['title', 'slug'], orderBy: { updatedAt: 'desc' }, filters: ['status', 'categoryId'], include: { category: { select: { name: true } } } },
  articleCategories: { model: 'articleCategory', permission: 'content.manage', search: ['name'], orderBy: { name: 'asc' } },
  doctors: {
    model: 'doctor', permission: 'doctors.manage', search: ['name', 'specialization'], orderBy: { name: 'asc' }, filters: ['kind'],
    include: { availability: { select: { weekday: true, startMinute: true, endMinute: true, slotMinutes: true } } }, nestedKeys: ['availability'],
    nested: async (tx, doctorId, b) => {
      if (!b.availability) return
      await tx.doctorAvailability.deleteMany({ where: { doctorId } })
      await tx.doctorAvailability.createMany({ data: b.availability.map((a: object) => ({ ...a, doctorId })) })
    },
  },
}

/** Only catalogue metadata, so any member of staff may read it for dropdowns. */
const READ: PermissionKey[] = ['dashboard.view', 'catalog.manage', 'labs.manage', 'marketing.manage', 'content.manage', 'doctors.manage', 'reports.manage', 'bookings.read', 'support.manage']

export const crudRoutes = Router()
const prepare = (key: AdminResource, r: Resource, body: unknown, partial: boolean) => {
  const schema = adminSchemas[key]
  const v = (partial ? schema.partial() : schema).parse(body) as Record<string, any>
  const rule = adminRefinements[key]
  if (rule && !rule.check(v)) throw new AppError(422, 'VALIDATION', rule.message, [{ path: rule.path.join('.'), message: rule.message }])
  const data = Object.fromEntries(Object.entries(v).filter(([k]) => !r.nestedKeys?.includes(k)).map(([k, x]) => [k, r.dates?.includes(k) && x ? new Date(x) : x]))
  return { v, data }
}
const checkRefs = async (tx: Tx, key: AdminResource, v: Record<string, any>) => {
  await mustExist(tx, key === 'articles' ? 'articleCategory' : 'testCategory', [v.categoryId])
  await mustExist(tx, 'parameter', v.parameterIds ?? [])
}

for (const key of Object.keys(resources) as AdminResource[]) {
  const r = resources[key]
  const base = `/${key}`
  const model = (c: Tx = db) => (c as any)[r.model]
  const shape = r.shape ?? ((x: any) => x)
  const load = async (rowId: string, c: Tx = db) => shape(must(await model(c).findFirst({ where: { id: rowId, ...r.fixed }, include: r.include })))
  const changed = async (req: Request, action: string, rowId: string, meta?: object) => {
    await audit(req, `${key}.${action}`, r.model, rowId, meta as Record<string, unknown>)
    await cache.bump('catalog')
    await r.after?.()
  }

  crudRoutes.get(base, allow(r.permission, ...READ), h(async (req) => {
    const { page: p, limit } = page(req, 500)
    const text = q(req, 'q')
    const where = {
      ...r.fixed,
      ...(text && { OR: r.search.map((f) => ({ [f]: { contains: text, mode: 'insensitive' } })) }),
      ...Object.fromEntries((r.filters ?? []).flatMap((f) => (q(req, f) ? [[f, q(req, f)]] : []))),
    }
    const [items, total] = await Promise.all([model().findMany({ where, orderBy: r.orderBy, include: r.include, skip: (p - 1) * limit, take: limit }), model().count({ where })])
    return { items: items.map(shape), total, page: p }
  }))
  crudRoutes.get(`${base}/:id`, allow(r.permission, ...READ), h((req) => load(id(req))))
  crudRoutes.post(base, allow(r.permission), h(async (req, res) => {
    const { v, data } = prepare(key, r, req.body, false)
    if (key === 'articles' && v.status === 'PUBLISHED') data.publishedAt = new Date()
    const rowId = await db.$transaction(async (tx) => {
      await checkRefs(tx, key, v)
      const row = await model(tx).create({ data })
      await r.nested?.(tx, row.id, v)
      return row.id as string
    })
    await changed(req, 'created', rowId)
    res.status(201)
    return load(rowId)
  }))
  crudRoutes.patch(`${base}/:id`, allow(r.permission), h(async (req) => {
    const before = await load(id(req))
    const { v, data } = prepare(key, r, req.body, true)
    // Cross-field rules are checked against the merged row, not just the changed fields.
    const iso = (x: any) => Object.fromEntries(Object.entries({ ...x, ...v }).map(([k, y]) => [k, y instanceof Date ? y.toISOString() : y]))
    const rule = adminRefinements[key]
    if (rule && !rule.check(iso(before))) throw new AppError(422, 'VALIDATION', rule.message, [{ path: rule.path.join('.'), message: rule.message }])
    if (key === 'articles' && v.status === 'PUBLISHED' && !before.publishedAt) data.publishedAt = new Date()
    await db.$transaction(async (tx) => {
      await checkRefs(tx, key, v)
      await model(tx).update({ where: { id: before.id }, data })
      await r.nested?.(tx, before.id, v)
    })
    await changed(req, 'updated', before.id, { fields: Object.keys(v) })
    return load(before.id)
  }))
  crudRoutes.delete(`${base}/:id`, allow(r.permission), h(async (req) => {
    const row = await load(id(req))
    await model().delete({ where: { id: row.id } })
    await changed(req, 'deleted', row.id, { name: row.name ?? row.title ?? row.code })
  }))
}
