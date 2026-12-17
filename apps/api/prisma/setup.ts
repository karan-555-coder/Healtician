import { db } from '../src/core'
import { MODELS } from '../src/generated/model-meta'

/**
 * Creates the collections, their indexes and the rules the database itself enforces.
 * Safe to run again, and needed after every change to schema.prisma.
 */
const filled = (f: string) => ({ $cond: [{ $ne: [{ $ifNull: [`$${f}`, null] }, null] }, 1, 0] })
const exactlyOne = (...f: string[]) => ({ $eq: [{ $add: f.map(filled) }, 1] })
const atLeast0 = (f: string) => ({ $gte: [`$${f}`, 0] })
const RULES: Record<string, object[]> = {
  collection_slots: [atLeast0('booked'), { $lte: ['$booked', '$capacity'] }, { $gt: ['$endAt', '$startAt'] }],
  booking_items: [exactlyOne('testId', 'packageId'), atLeast0('price')],
  bookings: [atLeast0('total')],
  payments: [atLeast0('amount'), atLeast0('refundedAmount'), { $lte: ['$refundedAmount', '$amount'] }, exactlyOne('bookingId', 'consultationId', 'subscriptionId')],
  refunds: [{ $gt: ['$amount', 0] }],
  diagnostic_tests: [atLeast0('discountedPrice'), { $lte: ['$discountedPrice', '$price'] }],
  test_packages: [atLeast0('discountedPrice'), { $lte: ['$discountedPrice', '$price'] }],
  consultations: [{ $gt: ['$endAt', '$startAt'] }],
}
interface Index { name: string; key: Record<string, number>; unique?: boolean; partialFilterExpression?: object; expireAfterSeconds?: number }
const EXTRA: Record<string, Index[]> = {
  // A doctor cannot hold two appointments at the same time.
  consultations: [{ name: 'consultation_one_per_time', key: { doctorId: 1, startAt: 1 }, unique: true, partialFilterExpression: { status: { $in: ['PENDING_PAYMENT', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW'] } } }],
  // One person holds a booking at a time.
  collector_assignments: [{ name: 'assignment_one_open', key: { bookingId: 1 }, unique: true, partialFilterExpression: { status: { $in: ['ASSIGNED', 'ACCEPTED'] } } }],
  // An account has one SELF member.
  family_members: [{ name: 'family_one_self', key: { ownerId: 1 }, unique: true, partialFilterExpression: { relation: 'SELF' } }],
  locks: [{ name: 'locks_expire', key: { at: 1 }, expireAfterSeconds: 86400 }],
}

const indexesOf = (name: string): Index[] => {
  const { fields, indexes, collection } = MODELS[name]!
  return indexes.flatMap<Index>(({ keys, unique }) => {
    const label = Object.entries(keys).map(([k, d]) => (d < 0 ? `${k}_desc` : k)).join('_')
    const empty = Object.keys(keys).filter((k) => fields[k]!.optional)
    if (!unique) return [{ name: `${collection}_${label}_idx`, key: keys }]
    if (!empty.length) return [{ name: `${collection}_${label}_key`, key: keys, unique: true }]
    // Many rows may have no value here, so only filled ones must be unique. Lookups cannot use such an index, hence the second one.
    const partialFilterExpression = Object.fromEntries(empty.map((k) => [k, { $type: fields[k]!.type === 'DateTime' ? 'date' : fields[k]!.type === 'String' ? 'string' : 'number' }]))
    return [{ name: `${collection}_${label}_key`, key: keys, unique: true, partialFilterExpression }, { name: `${collection}_${label}_idx`, key: keys }]
  })
}

const collections = new Map(Object.keys(MODELS).map((n) => [MODELS[n]!.collection, indexesOf(n)]))
collections.set('locks', [])
const run = (command: object) => db.$runCommandRaw(command as never) as Promise<any>
const have = new Set<string>((await run({ listCollections: 1, nameOnly: true, cursor: { batchSize: 1000 } })).cursor.firstBatch.map((c: { name: string }) => c.name))
for (const [collection, indexes] of collections) {
  const validator = RULES[collection] ? { $expr: { $and: RULES[collection] } } : {}
  await run(have.has(collection) ? { collMod: collection, validator } : { create: collection, validator })
  const all = [...indexes, ...(EXTRA[collection] ?? [])]
  if (all.length) await run({ createIndexes: collection, indexes: all })
}
console.log(`Database ready: ${collections.size} collections.`)
await db.$disconnect()
