import { Prisma, PrismaClient } from './generated/prisma/client'
import { MODELS } from './generated/model-meta'

/**
 * MongoDB through Prisma, with the guarantees the rest of the code relies on:
 * - An optional field that was not given is stored as null. MongoDB would leave it out, and then a search for null misses it.
 * - "Before", "not" and "not in" never match an empty field, and search text is taken literally, never as a pattern.
 * - Writes that check before they change run in a transaction, so two requests cannot both pass the check.
 * - MongoDB answers a collision with an error instead of waiting, so transactions are tried again.
 */

export type Tx = Prisma.TransactionClient
type Run = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>
export type Db = Omit<PrismaClient, '$transaction' | '$extends' | '$on'> & { $transaction: Run }
type Obj = Record<string, any>

const plain = (v: unknown): v is Obj => !!v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v))
const each = (v: any, fn: (x: any) => any) => (Array.isArray(v) ? v.map(fn) : fn(v))
const mapValues = (o: Obj, fn: (v: any, k: string) => any): Obj => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fn(v, k)]))
const literal = (s: unknown) => (typeof s === 'string' ? s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') : s)

// ───────────── Reading ─────────────

const RELATION_TESTS = ['some', 'every', 'none', 'is', 'isNot']
const fixWhere = (model: string, where: any): any => {
  if (!plain(where)) return where
  const filled: Obj[] = []
  const out = mapValues(where, (v, k) => {
    if (k === 'AND' || k === 'OR' || k === 'NOT') return each(v, (x) => fixWhere(model, x))
    const f = MODELS[model]!.fields[k]
    if (!f || !plain(v)) return v
    if (f.model) return Object.keys(v).some((x) => RELATION_TESTS.includes(x)) ? mapValues(v, (x) => fixWhere(f.type, x)) : fixWhere(f.type, v)
    if (f.optional && (v.lt !== undefined || v.lte !== undefined || v.notIn !== undefined || v.not != null)) filled.push({ [k]: { not: null } })
    return mapValues(v, (x, op) => (['contains', 'startsWith', 'endsWith'].includes(op) || (op === 'equals' && v.mode === 'insensitive') ? literal(x) : x))
  })
  if (filled.length) out.AND = [...(out.AND ? [out.AND].flat() : []), ...filled]
  return out
}
/** Filters can also sit inside include and select. */
const fixShape = (model: string, shape: any): any =>
  plain(shape)
    ? mapValues(shape, (v, k) => {
        if (k === '_count' && plain(v) && v.select) return { ...v, select: fixShape(model, v.select) }
        const f = MODELS[model]!.fields[k]
        return f?.model && plain(v) ? fixArgs(f.type, v) : v
      })
    : shape
const fixArgs = (model: string, args: Obj): Obj => ({
  ...args,
  ...(args.where && { where: fixWhere(model, args.where) }), ...(args.include && { include: fixShape(model, args.include) }), ...(args.select && { select: fixShape(model, args.select) }),
})

// ───────────── Writing ─────────────

/** The fields on `child` that point back at the parent it is created under. Prisma sets those itself. */
const backLink = (parent: string, child: string, relation?: string) =>
  Object.values(MODELS[child]!.fields).find((f) => f.fk && f.type === parent && f.relation === relation)?.fk ?? []

const fillNew = (model: string, data: any, skip: string[] = []): any => {
  if (!plain(data)) return data
  const { fields } = MODELS[model]!
  const out = fillNested(model, data)
  // With `role: { connect }` Prisma refuses raw ids beside it, so those are left to Prisma.
  const connected = Object.entries(fields).some(([k, f]) => f.fk && data[k] !== undefined)
  const ids = new Set(connected ? Object.values(fields).flatMap((f) => f.fk ?? []) : skip)
  for (const [k, f] of Object.entries(fields)) if (f.optional && !f.model && !f.json && !f.hasDefault && !ids.has(k) && out[k] === undefined) out[k] = null
  return out
}
const fillNested = (model: string, data: any): any =>
  plain(data)
    ? mapValues(data, (v, k) => {
        const f = MODELS[model]!.fields[k]
        if (!f?.model || !plain(v)) return v
        const add = (x: any) => fillNew(f.type, x, backLink(model, f.type, f.relation))
        const change = (x: any) => fillNested(f.type, x)
        return mapValues(v, (x, op) => {
          if (op === 'create') return each(x, add)
          if (op === 'createMany') return { ...x, data: each(x.data, add) }
          if (op === 'connectOrCreate') return each(x, (y) => ({ ...y, create: add(y.create) }))
          if (op === 'upsert') return each(x, (y) => ({ ...y, create: add(y.create), update: change(y.update) }))
          if (op === 'update') return each(x, (y) => (plain(y) && 'data' in y ? { ...y, data: change(y.data) } : change(y)))
          return x
        })
      })
    : data

const prepare = (model: string, operation: string, args: Obj | undefined): Obj => {
  if (!args) return {}
  const out = fixArgs(model, args)
  if (operation === 'create' || operation === 'createMany') out.data = each(args.data, (x) => fillNew(model, x))
  else if (operation === 'upsert') Object.assign(out, { create: fillNew(model, args.create), update: fillNested(model, args.update) })
  else if (operation === 'update') out.data = fillNested(model, args.data)
  return out
}

// ───────────── Trying again ─────────────

const COLLISION = /write ?conflict|deadlock|TransientTransaction|NoSuchTransaction|has been aborted|Unable to start a transaction/i
export const isCollision = (err: unknown) =>
  (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') ||
  ((err instanceof Prisma.PrismaClientKnownRequestError || err instanceof Prisma.PrismaClientUnknownRequestError) && COLLISION.test(err.message))
const GIVE_UP_MS = 20_000
const again = async <T>(fn: () => Promise<T>): Promise<T> => {
  const started = Date.now()
  for (let n = 0; ; n++) {
    try {
      return await fn()
    } catch (err) {
      if (!isCollision(err) || Date.now() - started > GIVE_UP_MS) throw err
      // A random wait, so the same two requests do not meet again.
      await new Promise((r) => setTimeout(r, 10 + Math.random() * Math.min(600, 30 * 2 ** n)))
    }
  }
}

/** Prisma changes rows in two steps for these: find, then write. */
const CHECK_THEN_WRITE = new Set(['updateMany', 'deleteMany', 'delete', 'upsert'])

export const openDatabase = (url: string, pool: number) => {
  const address = /[?&]maxPoolSize=/i.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}maxPoolSize=${pool}`
  const base = new PrismaClient({ datasourceUrl: address, transactionOptions: { maxWait: 10_000, timeout: 45_000 } })
  const inner = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (model === 'AuditLog' && /^(update|delete|upsert)/.test(operation)) throw new Error('audit_logs is append only')
          if (/Raw$/.test(operation)) return query(args)
          return query(prepare(model, operation, args as Obj) as typeof args)
        },
      },
    },
  })
  /** The function can run more than once, so it must not change anything outside the transaction. */
  const transaction: Run = (fn) => again(() => inner.$transaction((tx) => fn(tx as unknown as Tx)))
  const outer = inner.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (CHECK_THEN_WRITE.has(operation)) return transaction((tx) => (tx as any)[model[0]!.toLowerCase() + model.slice(1)][operation](args))
          return again(() => query(args))
        },
      },
    },
  })
  return new Proxy(outer, {
    get(target, key) {
      if (key === '$transaction') return transaction
      const v = Reflect.get(target, key)
      return typeof v === 'function' && String(key).startsWith('$') ? v.bind(target) : v
    },
  }) as unknown as Db
}

// ───────────── Locks and one-off rows ─────────────

/** One at a time per key, until the transaction ends. Take it before reading what it protects. */
export const lock = (tx: Tx, key: string) =>
  tx.$runCommandRaw({ update: 'locks', updates: [{ q: { _id: key }, u: { $inc: { n: 1 }, $currentDate: { at: true } }, upsert: true }] })
/** The same for one stored row, so it also collides with any other change to that row. */
export const lockRow = (tx: Tx, collection: string, id: string) =>
  tx.$runCommandRaw({ update: collection, updates: [{ q: { _id: id }, u: { $inc: { _lock: 1 } } }] })

/** Adds the rows whose key is not stored yet. `where` narrows down the rows that could be the same. */
export const createMissing = async <R extends object>(client: Tx | Db, model: string, rows: R[], where: object, key: (row: R) => string): Promise<number> => {
  if (!rows.length) return 0
  const run = async (tx: Tx) => {
    const table = (tx as any)[model]
    const have = new Set<string>((await table.findMany({ where })).map(key))
    const fresh = rows.filter((r) => !have.has(key(r)) && have.add(key(r)))
    if (fresh.length) await table.createMany({ data: fresh })
    return fresh.length
  }
  const open = (client as Db).$transaction as Run | undefined
  return open ? open(run) : run(client as Tx)
}
