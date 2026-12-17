import type { Server } from 'socket.io'
import { db, log, type Prisma, type Tx } from '../core'
import { createMissing } from '../database'

/** Set once by server.ts. Emitting is a no-op in tests and one-off scripts. */
export const realtime: { io: Server | null; emit(room: string, event: string, data: unknown): void } = {
  io: null,
  emit(room, event, data) {
    this.io?.to(room).emit(event, data)
  },
}

type After = (fn: () => unknown) => void
/** Runs a transaction, then its side effects, so nothing is announced that was rolled back. */
export const runTx = async <T>(fn: (tx: Tx, after: After) => Promise<T>): Promise<T> => {
  let later: (() => unknown)[] = []
  const out = await db.$transaction((tx) => {
    later = [] // Only the steps of the try that was saved may run.
    return fn(tx, (f) => later.push(f))
  })
  for (const f of later) {
    try {
      await f()
    } catch (err) {
      log.error({ err }, 'post-commit step failed')
    }
  }
  return out
}

/** Queues background work in the same transaction as the change that caused it. */
export const enqueue = async (tx: Tx, type: string, payload: Record<string, unknown>, opts: { runAt?: Date; dedupeKey?: string } = {}) => {
  const job = { type, payload: payload as Prisma.InputJsonValue, runAt: opts.runAt, dedupeKey: opts.dedupeKey }
  if (opts.dedupeKey) await createMissing(tx, 'job', [job], { dedupeKey: opts.dedupeKey }, (j) => j.dedupeKey!)
  else await tx.job.create({ data: job })
}

export interface Notice { type: string; title: string; body: string; link?: string; dedupeKey?: string }

export const notify = async (tx: Tx, after: After, userId: string, n: Notice) => {
  const row = await tx.notification.create({ data: { userId, type: n.type, title: n.title, body: n.body, link: n.link } })
  await enqueue(tx, 'push', { userId, title: n.title, body: n.body, link: n.link ?? null })
  after(() => realtime.emit(`user:${userId}`, 'notification', { id: row.id, ...n }))
}
