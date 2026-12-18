import { BRAND, bmi, bmiBand, istDateKey } from '@glocal-health/shared'
import { db, type Prisma } from '../core'

export const RULES_VERSION = 'v1'
/** Below this share of known inputs we show what is missing instead of a score. */
export const MIN_COVERAGE = 40

export interface ScoreInputs {
  avgSteps: number | null
  bmi: number | null
  bp: { sys: number; dia: number } | null
  fastingSugar: number | null
  avgSleep: number | null
  avgWater: number | null
  avgFruitVeg: number | null
  tobaccoFree: boolean | null
  avgStress: number | null
}
export interface ScoreComponent { key: string; label: string; weight: number; score: number | null; detail: string; tip: string }

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)))
/** 100 inside [lo, hi], falling in a straight line to 0 at the outer bounds. */
export const band = (v: number, zeroLow: number, lo: number, hi: number, zeroHigh: number) =>
  v < lo ? clamp(((v - zeroLow) / (lo - zeroLow)) * 100) : v > hi ? clamp(((zeroHigh - v) / (zeroHigh - hi)) * 100) : 100

/**
 * Transparent wellness score. It is a lifestyle indicator built from what the
 * user logged, not a clinical risk score. Weights add up to 100; missing inputs
 * are left out and the rest is re-weighted.
 */
export const computeScore = (i: ScoreInputs) => {
  const c: ScoreComponent[] = [
    { key: 'activity', label: 'Daily steps', weight: 20, score: i.avgSteps === null ? null : clamp((i.avgSteps / 8000) * 100), detail: i.avgSteps === null ? 'No steps logged this week' : `${Math.round(i.avgSteps).toLocaleString('en-IN')} a day this week`, tip: 'Full marks at 8,000 steps a day. A 10-minute walk after each meal adds about 3,000.' },
    { key: 'weight', label: 'Body mass index', weight: 15, score: i.bmi === null ? null : band(i.bmi, 13, 18.5, 23, 38), detail: i.bmi === null ? 'Add your height and weight' : `BMI ${i.bmi}: ${bmiBand(i.bmi).label.toLowerCase()}`, tip: 'Full marks between 18.5 and 23, the range advised for Indian adults.' },
    { key: 'bp', label: 'Blood pressure', weight: 20, score: i.bp === null ? null : Math.min(band(i.bp.sys, 70, 90, 120, 180), band(i.bp.dia, 40, 60, 80, 120)), detail: i.bp === null ? 'No reading in 90 days' : `${i.bp.sys}/${i.bp.dia} mmHg`, tip: 'Full marks up to 120/80. Less salt and regular activity both help.' },
    { key: 'sugar', label: 'Fasting sugar', weight: 15, score: i.fastingSugar === null ? null : band(i.fastingSugar, 40, 70, 99, 200), detail: i.fastingSugar === null ? 'No reading in 90 days' : `${i.fastingSugar} mg/dL`, tip: 'Full marks between 70 and 99 mg/dL.' },
    { key: 'sleep', label: 'Sleep', weight: 10, score: i.avgSleep === null ? null : band(i.avgSleep, 3, 7, 9, 13), detail: i.avgSleep === null ? 'Not logged this week' : `${i.avgSleep.toFixed(1)} hours a night`, tip: 'Full marks for 7 to 9 hours.' },
    { key: 'food', label: 'Fruit, vegetables and water', weight: 10, score: i.avgWater === null && i.avgFruitVeg === null ? null : clamp((((i.avgWater ?? 0) / 8 + (i.avgFruitVeg ?? 0) / 5) / ((i.avgWater === null ? 0 : 1) + (i.avgFruitVeg === null ? 0 : 1))) * 100), detail: i.avgWater === null && i.avgFruitVeg === null ? 'Not logged this week' : `${(i.avgWater ?? 0).toFixed(0)} glasses, ${(i.avgFruitVeg ?? 0).toFixed(0)} servings a day`, tip: 'Full marks for 8 glasses of water and 5 servings.' },
    { key: 'habits', label: 'Tobacco and stress', weight: 10, score: i.tobaccoFree === null && i.avgStress === null ? null : clamp((i.tobaccoFree === false ? 0 : 60) + (i.avgStress === null ? 40 : ((5 - i.avgStress) / 4) * 40)), detail: i.tobaccoFree === null && i.avgStress === null ? 'Not logged this week' : `${i.tobaccoFree === false ? 'Tobacco used' : 'Tobacco free'}${i.avgStress === null ? '' : `, stress ${i.avgStress.toFixed(0)} of 5`}`, tip: 'Staying tobacco free is worth 60 of these 100 points.' },
  ]
  const known = c.filter((x) => x.score !== null)
  const coverage = known.reduce((s, x) => s + x.weight, 0)
  const score = coverage ? Math.round(known.reduce((s, x) => s + x.score! * x.weight, 0) / coverage) : 0
  return { score, coverage, components: c }
}

const avg = (v: (number | null)[]) => {
  const n = v.filter((x): x is number => x !== null)
  return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null
}

export const refreshScore = async (memberId: string) => {
  const today = new Date(istDateKey())
  const weekAgo = new Date(today.getTime() - 6 * 86400_000)
  const since = new Date(Date.now() - 90 * 86400_000)
  const [member, metrics, activity, logs] = await Promise.all([
    db.familyMember.findUniqueOrThrow({ where: { id: memberId } }),
    db.healthMetric.findMany({ where: { memberId, measuredAt: { gte: since } }, orderBy: { measuredAt: 'desc' } }),
    db.dailyActivity.findMany({ where: { memberId, date: { gte: weekAgo } } }),
    db.lifestyleLog.findMany({ where: { memberId, date: { gte: weekAgo } } }),
  ])
  const latest = (t: string) => metrics.find((m) => m.type === t)
  const weight = latest('WEIGHT') ?? (await db.healthMetric.findFirst({ where: { memberId, type: 'WEIGHT' }, orderBy: { measuredAt: 'desc' } }))
  const bp = latest('BLOOD_PRESSURE')
  const tobacco = logs.filter((l) => l.tobaccoFree !== null)
  const result = computeScore({
    avgSteps: avg(activity.map((a) => a.steps)),
    bmi: weight && member.heightCm ? bmi(weight.value, member.heightCm) : null,
    bp: bp?.value2 != null ? { sys: bp.value, dia: bp.value2 } : null,
    fastingSugar: latest('BLOOD_SUGAR_FASTING')?.value ?? null,
    avgSleep: avg(logs.map((l) => l.sleepHours)),
    avgWater: avg(logs.map((l) => l.waterGlasses)),
    avgFruitVeg: avg(logs.map((l) => l.fruitVegServings)),
    tobaccoFree: tobacco.length ? tobacco.every((l) => l.tobaccoFree) : null,
    avgStress: avg(logs.map((l) => l.stressLevel)),
  })
  if (result.coverage >= MIN_COVERAGE) {
    const data = { score: result.score, coverage: result.coverage, components: result.components as unknown as Prisma.InputJsonValue, rulesVersion: RULES_VERSION }
    await db.healthScore.upsert({ where: { memberId_date: { memberId, date: today } }, create: { memberId, date: today, ...data }, update: data })
  }
  const history = await db.healthScore.findMany({ where: { memberId }, orderBy: { date: 'desc' }, take: 30, select: { date: true, score: true } })
  const usesDemo = [...metrics, ...activity, ...logs].some((x) => x.source === 'DEMO')
  return {
    ...result,
    score: result.coverage >= MIN_COVERAGE ? result.score : null,
    minCoverage: MIN_COVERAGE,
    rulesVersion: RULES_VERSION,
    isDemo: usesDemo,
    history: history.reverse(),
    tips: result.components.filter((c) => c.score !== null && c.score < 80).sort((a, b) => (100 - b.score!) * b.weight - (100 - a.score!) * a.weight).slice(0, 3).map((c) => ({ key: c.key, title: c.label, body: c.tip })),
    note: `${BRAND.wellnessScore} is a lifestyle indicator based on what you log. It is not a medical assessment.`,
  }
}

/** Stride from height, and net walking cost of about 0.5 kcal per kg per km. */
export const activityFromSteps = (steps: number, heightCm: number | null, weightKg: number | null) => {
  const distanceM = Math.round((steps * (heightCm ?? 165) * 0.414) / 100)
  return { distanceM, calories: Math.round((distanceM / 1000) * (weightKg ?? 65) * 0.5) }
}
