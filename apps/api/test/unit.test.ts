import { BOOKING_STATUSES, DEFAULT_ROLE_PERMISSIONS, ageFrom, bmi, canTransition, discountPercent, flagFor, formatMoney, istDateKey, istDayStart, phoneSchema, rangeText } from '@glocal-health/shared'
import { describe, expect, it } from 'vitest'
import { hashPassword, checkPassword, readLink, signLink } from '../src/core'
import { emergencyReply, explainByRules } from '../src/services/ai'
import { computeScore } from '../src/services/health'
import { pickRange } from '../src/services/reports'
import { estimateEta } from '../src/services/tracking'
import { sniffMime } from '../src/storage'

describe('money and dates', () => {
  it('formats paise in Indian style', () => {
    expect(formatMoney(99900)).toBe('₹999')
    expect(formatMoney(12345678)).toBe('₹1,23,456.78')
    expect(discountPercent(200, 150)).toBe(25)
  })
  it('uses the Indian day, not the server day', () => {
    expect(istDateKey(new Date('2026-03-01T19:00:00Z'))).toBe('2026-03-02')
    expect(istDayStart('2026-03-02').toISOString()).toBe('2026-03-01T18:30:00.000Z')
  })
  it('counts age by birthday', () => {
    expect(ageFrom(new Date('2000-06-15'), new Date('2026-06-14T12:00:00Z'))).toBe(25)
    expect(ageFrom(new Date('2000-06-15'), new Date('2026-06-15T12:00:00Z'))).toBe(26)
  })
  it('cleans phone numbers and rejects bad ones', () => {
    for (const p of ['9876543210', '+91 98765 43210', '09876543210', '919876543210']) expect(phoneSchema.parse(p)).toBe('9876543210')
    for (const p of ['1234567890', '98765', '98765432101']) expect(phoneSchema.safeParse(p).success).toBe(false)
  })
})

describe('lab results', () => {
  it('flags values on and around the limits', () => {
    expect([flagFor(3.9, 4, 10), flagFor(4, 4, 10), flagFor(10, 4, 10), flagFor(10.1, 4, 10)]).toEqual(['LOW', 'NORMAL', 'NORMAL', 'HIGH'])
    expect(flagFor(250, null, 200)).toBe('HIGH')
    expect(flagFor(45, 50, null)).toBe('LOW')
  })
  it('never calls a value normal without a range', () => {
    expect(flagFor(5, null, null)).not.toBe('NORMAL')
    expect(flagFor(null, 1, 2)).not.toBe('NORMAL')
  })
  it('prints open ranges', () => expect(rangeText(null, 200)).toMatch(/200/))
  it('prefers the range for the person’s sex and age', () => {
    const r = (gender: any, ageMin: number, ageMax: number, low: number) => ({ gender, ageMin, ageMax, low, high: null })
    const ranges = [r(null, 0, 150, 1), r('FEMALE', 0, 150, 2), r('FEMALE', 60, 150, 3)]
    expect(pickRange(ranges, 'MALE', 30)?.low).toBe(1)
    expect(pickRange(ranges, 'FEMALE', 30)?.low).toBe(2)
    expect(pickRange([r('MALE', 0, 150, 9)], 'FEMALE', 30)).toBeFalsy()
  })
  it('calculates BMI', () => expect(bmi(70, 175)).toBeCloseTo(22.9, 1))
})

describe('booking rules', () => {
  it('cannot skip the lab or reopen a finished booking', () => {
    expect(canTransition('HOME_COLLECTION', 'SAMPLE_COLLECTED', 'REPORT_READY')).toBe(false)
    for (const s of BOOKING_STATUSES) {
      expect(canTransition('HOME_COLLECTION', 'REPORT_READY', s)).toBe(false)
      expect(canTransition('HOME_COLLECTION', 'CANCELLED', s)).toBe(false)
    }
  })
  it('gives customers no staff permissions', () => expect(DEFAULT_ROLE_PERMISSIONS.CUSTOMER).toEqual([]))
  it('estimates arrival from distance', () => {
    const e = estimateEta({ lat: 28.49, lng: 77.07 }, { lat: 28.42, lng: 77.1 })
    expect(e.km).toBeGreaterThan(8)
    expect(e.minutes).toBeGreaterThan(20)
    expect(estimateEta({ lat: 1, lng: 1 }, { lat: 1, lng: 1 }).minutes).toBeLessThanOrEqual(1)
  })
})

describe('wellness score', () => {
  const empty = { avgSteps: null, bmi: null, bp: null, fastingSugar: null, avgSleep: null, avgWater: null, avgFruitVeg: null, tobaccoFree: null, avgStress: null }
  it('reports how much it knows instead of guessing', () => {
    expect(computeScore(empty).coverage).toBe(0)
    const some = computeScore({ ...empty, avgSteps: 4000 })
    expect(some).toMatchObject({ score: 50, coverage: 20 })
  })
  it('gives full marks inside every healthy range', () =>
    expect(computeScore({ avgSteps: 9000, bmi: 21, bp: { sys: 115, dia: 75 }, fastingSugar: 88, avgSleep: 8, avgWater: 8, avgFruitVeg: 5, tobaccoFree: true, avgStress: 1 })).toMatchObject({ score: 100, coverage: 100 }))
})

describe('AI safety', () => {
  it('answers emergencies before anything else', () => {
    expect(emergencyReply('I have severe chest pain and cannot breathe')).toBeTruthy()
    expect(emergencyReply('what is a lipid profile')).toBeFalsy()
  })
  it('explains by rules without diagnosing or prescribing', () => {
    const out = explainByRules({ age: 40, gender: 'male', parameters: [{ code: 'HBA1C', name: 'HbA1c', group: 'Diabetes', value: 7.4, textValue: null, unit: '%', refLow: 4, refHigh: 5.6, flag: 'HIGH', description: 'Average sugar.', previous: null }] })
    const text = JSON.stringify(out).toLowerCase()
    expect(out.engine).toBe('rules')
    expect(text).toContain('hba1c')
    expect(text).not.toMatch(/you have diabetes|metformin|\btake \d+ ?mg/)
  })
})

describe('security helpers', () => {
  it('hashes passwords with a salt', async () => {
    const [a, b] = await Promise.all([hashPassword('correct horse'), hashPassword('correct horse')])
    expect(a).not.toBe(b)
    expect(await checkPassword('correct horse', a)).toBe(true)
    expect(await checkPassword('wrong', a)).toBe(false)
    expect(await checkPassword('x', null)).toBe(false)
  })
  it('rejects changed, expired and wrong-purpose links', () => {
    const t = signLink({ kind: 'report', id: 'a' }, 60)
    expect(readLink<{ id: string }>(t, 'report').id).toBe('a')
    expect(() => readLink(t, 'pay')).toThrow()
    expect(() => readLink(t.slice(0, -2) + 'xx', 'report')).toThrow()
    expect(() => readLink(signLink({ kind: 'report', id: 'a' }, -1), 'report')).toThrow()
  })
  it('detects file type from content', () => {
    expect(sniffMime(Buffer.from('%PDF-1.7 rest of file'))).toBe('application/pdf')
    expect(sniffMime(Buffer.from('<script>alert(1)</script>'))).toBeFalsy()
  })
})

describe('failure alerts', () => {
  it('sends one alert per kind and never the error text', async () => {
    const { alert, env } = await import('../src/core')
    const sent: string[] = [], real = globalThis.fetch
    globalThis.fetch = (async (_u: unknown, init: RequestInit) => { sent.push(String(init.body)); return new Response('ok') }) as typeof fetch
    try {
      env.ALERT_WEBHOOK_URL = 'https://alerts.example/hook'
      alert('Error', 'GET /x'); alert('Error', 'GET /x'); alert('Error', 'GET /y')
    } finally { globalThis.fetch = real; env.ALERT_WEBHOOK_URL = undefined }
    expect(sent).toHaveLength(2)
    expect(sent[0]).toContain('GET /x')
  })
})
