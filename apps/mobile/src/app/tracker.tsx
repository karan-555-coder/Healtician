import { Pedometer } from 'expo-sensors'
import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { METRICS, activitySchema, bmiBand, goalSchema, istDateKey, istDayStart, lifestyleSchema, metricSchema, type MetricType } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { fmtDate, fmtDay, fmtWhen, num } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Goal, Lifestyle, Summary } from '@/lib/types'
import { Button, Card, Check, Chips, DemoNote, Empty, Field, Link, Note, Pill, Q, Row, Screen, T, act, useForm, useGet } from '@/ui'
import { PeopleBar, usePeople } from '@/ui/cards'
import { BarChart, LineChart } from '@/ui/charts'
import { confirm } from '@/ui/dialog'

const n = (s: string) => (s.trim() === '' ? undefined : Number(s.replace(',', '.')))
const str = (x: number | null | undefined) => (x == null ? '' : String(x))
const Vitals = ({ s, base }: { s: Summary; base: string }) => {
  const [type, setType] = useState<MetricType>('WEIGHT')
  const f = useForm({ value: '', value2: '', heightCm: str(s.member.heightCm) }), m = METRICS[type], bp = type === 'BLOOD_PRESSURE'
  const rows = s.metrics.filter((x) => x.type === type)
  const save = async () => { if (await f.submit(metricSchema, { type, value: n(f.v.value), value2: bp ? n(f.v.value2) : undefined }, (d) => api.post(`${base}/metrics`, d), 'Saved')) f.setV({ ...f.v, value: '', value2: '' }) }
  return (
    <>
      <Chips options={(Object.keys(METRICS) as MetricType[]).map((k) => [k, METRICS[k].label] as const)} value={type} onChange={(k) => { setType(k); f.setV({ ...f.v, value: '', value2: '' }) }} />
      <Card><T v="h2">{m.label}</T>
        {rows.length ? <LineChart points={rows.map((r) => ({ label: fmtDate(r.measuredAt), value: r.value, value2: bp ? r.value2 : null }))} unit={m.unit} names={bp ? ['Upper', 'Lower'] : undefined} /> : <Empty icon="chart-line" title="No readings yet" body="Add your first one below." />}
        {rows.some((r) => r.source === 'DEMO') && <DemoNote text="Includes demo readings, not real measurements." />}</Card>
      <Card><T v="h2">Add a reading</T><Row top><View style={{ flex: 1 }}><Field label={bp ? 'Upper (systolic)' : `${m.label} (${m.unit})`} {...f.bind('value')} keyboardType="decimal-pad" /></View>{bp && <View style={{ flex: 1 }}><Field label="Lower (diastolic)" {...f.bind('value2')} keyboardType="decimal-pad" /></View>}</Row><Button label="Save reading" onPress={save} /></Card>
      {type === 'WEIGHT' && <Card><Row between><T v="h2">Body mass index</T>{s.bmi != null && <Pill label={bmiBand(s.bmi).label} tone={bmiBand(s.bmi).tone} />}</Row><T v="h1">{s.bmi ?? '–'}</T><T v="small" c={C.sub}>Uses the ranges advised for Indian adults. It does not apply to children or during pregnancy.</T>
        <Row style={{ alignItems: 'flex-end' }}><View style={{ flex: 1 }}><Field label="Height (cm)" value={f.v.heightCm} onChangeText={(x) => f.set('heightCm', x)} keyboardType="decimal-pad" /></View><Button kind="soft" label="Save" disabled={!n(f.v.heightCm)} onPress={() => act(() => api.put(`${base}/height`, { heightCm: n(f.v.heightCm) }), 'Height saved')} /></Row></Card>}
      {rows.length > 0 && <Card><T v="h2">Readings</T>{rows.slice(-8).reverse().map((r) => <Row key={r.id} between><View><T v="h3">{r.value}{r.value2 != null ? `/${r.value2}` : ''} {m.unit}</T><T v="small" c={C.sub}>{fmtWhen(r.measuredAt)}</T></View><Link label="Remove" color={C.danger} onPress={async () => { if (await confirm({ title: 'Remove this reading?', action: 'Remove', danger: true })) await act(() => api.del(`${base}/metrics/${r.id}`)) }} /></Row>)}</Card>}
    </>
  )
}
const Steps = ({ base, today }: { base: string; today: Summary['today'] }) => {
  const [days, setDays] = useState(14), q = useGet<{ target: number; from: string; days: { date: string; steps: number; distanceM: number; calories: number; source: string }[] }>(`${base}/activity?days=${days}`)
  const f = useForm({ steps: '' }), [phone, setPhone] = useState(false)
  useEffect(() => { if (Platform.OS === 'ios') void Pedometer.isAvailableAsync().then(setPhone) }, [])
  const put = (steps: number | undefined, source: string) => f.submit(activitySchema, { date: istDateKey(), steps, source }, (d) => api.put(`${base}/activity`, d), 'Steps saved')
  const fromPhone = () => act(async () => { if (!(await Pedometer.requestPermissionsAsync()).granted) throw new Error('Allow motion access in your phone settings first.'); const { steps } = await Pedometer.getStepCountAsync(istDayStart(istDateKey()), new Date()); await put(steps, 'PEDOMETER') })
  return (
    <>
      <Chips wrap options={[[7, '7 days'], [14, '14 days'], [30, '30 days']] as const} value={days} onChange={setDays} />
      <Card><Q q={q} rows={1}>{(d) => {
        const bars = Array.from({ length: days }, (_, i) => { const date = new Date(Date.parse(d.from) + i * 86400_000).toISOString().slice(0, 10); return { label: fmtDay(date).replace(/ \d{4}$/, ''), value: d.days.find((x) => x.date === date)?.steps ?? 0 } })
        return <><T v="h2">Steps</T><BarChart bars={bars} unit="steps" target={d.target} />{d.days.some((x) => x.source === 'DEMO') && <DemoNote text="Includes demo activity, not real steps." />}</>
      }}</Q></Card>
      <Card><T v="h2">Today</T><T v="small" c={C.sub}>{today.activity ? `${num(today.activity.steps)} steps, about ${(today.activity.distanceM / 1000).toFixed(1)} km and ${today.activity.calories} kcal (estimates)` : 'Nothing logged yet'}</T>
        <Field label="Steps today" {...f.bind('steps')} keyboardType="number-pad" /><Button label="Save steps" onPress={() => put(n(f.v.steps), 'MANUAL')} />
        {phone && <Button kind="soft" icon="cellphone" label="Read from this phone" onPress={fromPhone} />}
        <T v="small" c={C.sub}>Apple Health and Health Connect are not linked yet. {phone ? 'You can read today’s count from this phone or type it in.' : 'Please type in the count from your phone or watch.'}</T></Card>
    </>
  )
}
const Habits = ({ base, l }: { base: string; l: Lifestyle | null }) => {
  const f = useForm({ sleepHours: str(l?.sleepHours), waterGlasses: str(l?.waterGlasses), fruitVegServings: str(l?.fruitVegServings), tobaccoFree: l?.tobaccoFree ?? null, stressLevel: l?.stressLevel ?? null })
  const save = () => f.submit(lifestyleSchema, { date: istDateKey(), sleepHours: n(f.v.sleepHours), waterGlasses: n(f.v.waterGlasses), fruitVegServings: n(f.v.fruitVegServings), tobaccoFree: f.v.tobaccoFree, stressLevel: f.v.stressLevel }, (d) => api.put(`${base}/lifestyle`, d), 'Today is saved')
  return (
    <Card><T v="h2">Today’s habits</T><Field label="Hours of sleep last night" {...f.bind('sleepHours')} keyboardType="decimal-pad" /><Field label="Glasses of water" {...f.bind('waterGlasses')} keyboardType="number-pad" /><Field label="Servings of fruit and vegetables" {...f.bind('fruitVegServings')} keyboardType="number-pad" />
      <Check label="No tobacco today" on={!!f.v.tobaccoFree} onPress={() => f.set('tobaccoFree', !f.v.tobaccoFree)} /><T v="small">Stress, 1 is calm and 5 is very stressed</T><Chips wrap options={[1, 2, 3, 4, 5].map((x) => [x, String(x)] as const)} value={f.v.stressLevel} onChange={(x) => f.set('stressLevel', x)} /><Button label="Save today" onPress={save} /></Card>
  )
}
const GOALS = { WEIGHT: ['Weight', 'kg'], STEPS: ['Steps a day', 'steps'], SLEEP: ['Sleep a night', 'hours'], WATER: ['Water a day', 'glasses'] } as const
const Goals = ({ base, goals }: { base: string; goals: Goal[] }) => {
  const [type, setType] = useState<Goal['type']>('STEPS'), f = useForm({ target: '' })
  return (
    <>
      {!goals.length && <Empty icon="flag-outline" title="No goals yet" body="Set one small target to start." />}
      {goals.length > 0 && <Card>{goals.map((g) => <Row key={g.type} between><View><T v="h3">{GOALS[g.type][0]}</T><T v="small" c={C.sub}>{num(g.target)} {GOALS[g.type][1]}{g.startValue != null ? `, started at ${g.startValue}` : ''}</T></View><Link label="Remove" color={C.danger} onPress={() => act(() => api.del(`${base}/goals/${g.type}`))} /></Row>)}</Card>}
      <Card><T v="h2">Set a goal</T><Chips wrap options={(Object.keys(GOALS) as Goal['type'][]).map((k) => [k, GOALS[k][0]] as const)} value={type} onChange={setType} /><Field label={`Target (${GOALS[type][1]})`} {...f.bind('target')} keyboardType="decimal-pad" /><Button label="Save goal" onPress={async () => { if (await f.submit(goalSchema, { type, target: n(f.v.target) }, (d) => api.put(`${base}/goals`, d), 'Goal saved')) f.set('target', '') }} /></Card>
    </>
  )
}
export default function Tracker() {
  const p = usePeople('canManageHealth'), base = `/health/${p.who?.id}`, q = useGet<Summary>(p.who ? `${base}/summary` : null)
  const [tab, setTab] = useState<'vitals' | 'steps' | 'habits' | 'goals'>('vitals')
  return (
    <Screen title="Health tracker"><PeopleBar {...p} />
      <Chips wrap options={[['vitals', 'Readings'], ['steps', 'Steps'], ['habits', 'Habits'], ['goals', 'Goals']] as const} value={tab} onChange={setTab} />
      <Q q={q}>{(s) => tab === 'vitals' ? <Vitals key={s.member.id} s={s} base={base} /> : tab === 'steps' ? <Steps base={base} today={s.today} /> : tab === 'habits' ? <Habits key={s.member.id} base={base} l={s.today.lifestyle} /> : <Goals base={base} goals={s.goals} />}</Q>
      <Note>These are your own records. Very high or low readings, or feeling unwell, are reasons to speak to a doctor.</Note>
    </Screen>
  )
}
