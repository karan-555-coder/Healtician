import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '../src/core'
import { createMissing, lock } from '../src/database'

const tag = () => crypto.randomUUID()
const coupon = (code: string, extra: object = {}) => ({ code, title: 'DB test', type: 'FLAT' as const, value: 1, startsAt: new Date(), endsAt: new Date(Date.now() + 1000), ...extra })

describe('database layer', () => {
  it('stores empty optional fields, so a search for "nothing" finds them', async () => {
    const c = await db.coupon.create({ data: coupon(tag()) })
    expect(await db.coupon.count({ where: { id: c.id, usageLimit: null, userId: null } })).toBe(1)
    // An empty value is neither below a number nor different from one.
    expect(await db.coupon.count({ where: { id: c.id, usageLimit: { lt: 5 } } })).toBe(0)
    expect(await db.coupon.count({ where: { id: c.id, usageLimit: { not: 5 } } })).toBe(0)
    expect(await db.coupon.count({ where: { id: c.id, usageLimit: { notIn: [5] } } })).toBe(0)
  })
  it('takes search text literally', async () => {
    const t = tag()
    await db.coupon.create({ data: coupon(t, { title: `${t} 50% (a.b) [x]` }) })
    const found = (contains: string) => db.coupon.count({ where: { title: { startsWith: t }, AND: [{ title: { contains, mode: 'insensitive' } }] } })
    for (const s of ['50%', '(A.B)', '[x]']) expect(await found(s), s).toBe(1)
    for (const s of ['aXb', '.*', '\\', '((', '%)_']) expect(await found(s), s).toBe(0)
  })
  it('never lets parallel requests pass the same check', async () => {
    const c = await db.coupon.create({ data: coupon(tag(), { usageLimit: 3 }) })
    const use = () => db.coupon.updateMany({ where: { id: c.id, usedCount: { lt: db.coupon.fields.usageLimit } }, data: { usedCount: { increment: 1 } } })
    const won = (await Promise.all(Array.from({ length: 15 }, use))).reduce((n, r) => n + r.count, 0)
    expect(won).toBe(3)
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).usedCount).toBe(3)
  })
  it('lets one holder of a lock in at a time', async () => {
    const userId = (await db.user.findFirstOrThrow()).id, type = tag()
    const once = () => db.$transaction(async (tx) => {
      await lock(tx, type)
      if (await tx.notification.count({ where: { type } })) return 0
      await tx.notification.create({ data: { userId, type, title: 'x', body: 'x' } })
      return 1
    })
    expect((await Promise.all(Array.from({ length: 8 }, once))).filter(Boolean)).toHaveLength(1)
  })
  it('adds a row once when several try together', async () => {
    const dedupeKey = tag()
    const add = () => createMissing(db, 'job', [{ type: 'noop', payload: {}, status: 'DONE', dedupeKey }], { dedupeKey }, (j) => j.dedupeKey)
    expect((await Promise.all(Array.from({ length: 6 }, add))).reduce((a, b) => a + b)).toBe(1)
  })
  it('keeps unique fields unique but allows many empty ones', async () => {
    const roleId = (await db.role.findFirstOrThrow({ where: { key: 'CUSTOMER' } })).id, email = `${tag()}@example.com`
    const add = (e?: string) => db.user.create({ data: { roleId, email: e, referralCode: tag() } })
    await add(); await add(); await add(email)
    await expect(add(email)).rejects.toMatchObject({ code: 'P2002' })
  })
  it('refuses rows that break a rule', async () => {
    const slot = await db.collectionSlot.findFirstOrThrow()
    await expect(db.collectionSlot.update({ where: { id: slot.id }, data: { booked: slot.capacity + 1 } })).rejects.toThrow()
    const member = await db.familyMember.findFirstOrThrow({ where: { relation: 'SELF' } })
    const { id: _, ...copy } = member
    await expect(db.familyMember.create({ data: copy })).rejects.toMatchObject({ code: 'P2002' })
  })
})
