import { istDateKey } from '@glocal-health/shared'
import request from 'supertest'
import { createApp } from '../src/app'
import { db } from '../src/core'

export const app = createApp()
export const PASSWORD = 'Demo-Pass-2026!'
export const api = (path: string) => `/api/v1${path}`

/** A signed-in client. `expectOk` fails the test with the server's own message. */
export class Client {
  constructor(public token = '', public refreshToken = '') {}
  private send(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) {
    const r = request(app)[method](path.startsWith('//') ? path.slice(1) : api(path))
    if (this.token) void r.set('authorization', `Bearer ${this.token}`)
    return body ? r.send(body) : r
  }
  raw = { get: (p: string) => this.send('get', p), post: (p: string, b?: object) => this.send('post', p, b ?? {}), put: (p: string, b: object) => this.send('put', p, b), patch: (p: string, b: object) => this.send('patch', p, b), delete: (p: string) => this.send('delete', p) }
  private async ok(r: ReturnType<Client['send']>): Promise<any> {
    const res = await r
    if (res.status >= 400) throw new Error(`${res.status} ${JSON.stringify(res.body)}`)
    return res.body
  }
  get = (p: string) => this.ok(this.send('get', p))
  post = (p: string, b?: object) => this.ok(this.send('post', p, b ?? {}))
  put = (p: string, b: object) => this.ok(this.send('put', p, b))
  patch = (p: string, b: object) => this.ok(this.send('patch', p, b))
  del = (p: string) => this.ok(this.send('delete', p))
}

let n = 0
export const newPhone = () => `8${String(Date.now()).slice(-6)}${String(n++).padStart(3, '0')}`

export const login = async (phone: string) => {
  const c = new Client()
  const otp = await c.post('/auth/otp/request', { phone })
  const s = await c.post('/auth/otp/verify', { phone, code: otp.demoCode })
  return new Client(s.accessToken, s.refreshToken)
}
export const staffLogin = async (email: string) => {
  const s = await new Client().post('/auth/staff/login', { email: `${email}@demo.healthician.example`, password: PASSWORD })
  return new Client(s.accessToken, s.refreshToken)
}
export const newCustomer = async (extra: object = {}) => {
  const phone = newPhone()
  const c = await login(phone)
  const me = await c.post('/me/register', { fullName: 'Test Person', gender: 'FEMALE', dateOfBirth: '1990-01-15', consents: { HEALTH_DATA: true, AI_ANALYSIS: false, MARKETING: false }, ...extra })
  const address = await c.post('/addresses', { label: 'Home', line1: '12 Test Street', city: 'Gurugram', state: 'Haryana', pincode: '122001', lat: 28.46, lng: 77.03 })
  return { c, phone, me, memberId: me.selfMemberId as string, userId: me.id as string, address }
}

export const dayFromNow = (n: number) => istDateKey(new Date(Date.now() + n * 86400_000))
export const freeSlot = async (c: Client, offset = 2, where = 'pincode=122001') => {
  const slots = await c.get(`/catalog/slots?date=${dayFromNow(offset)}&${where}`)
  const s = slots.find((x: any) => x.available)
  if (!s) throw new Error('no free slot')
  return s
}
let key = 0
export const orderFor = async (who: Awaited<ReturnType<typeof newCustomer>>, slug: string, over: Record<string, unknown> = {}) => {
  const kind = over.kind ?? 'TEST'
  const item = await who.c.get(`/catalog/${kind === 'TEST' ? 'tests' : 'packages'}/${slug}`)
  const { kind: _k, slotId, ...rest } = over
  const base = { type: 'HOME_COLLECTION', items: [{ kind, id: item.id, memberIds: [who.memberId] }], couponCode: rest.couponCode, laboratoryId: rest.laboratoryId }
  const quote = await who.c.post('/bookings/quote', base)
  return { ...base, addressId: who.address.id, slotId: slotId ?? (await freeSlot(who.c)).id, paymentMethod: 'CASH', idempotencyKey: `test-key-${Date.now()}-${key++}`, expectedTotal: quote.total, ...rest }
}
export const pathOf = (url: string) => '/' + url.replace(/^https?:\/\/[^/]+/, '')
export { db }
