import { View } from 'react-native'
import { fmtDay, num } from '@/lib/format'
import { C } from '@/lib/theme'
import type { DietPlan } from '@/lib/types'
import { Card, Disclaimer, Divider, Empty, Q, Row, Screen, T, go, useGet } from '@/ui'
import { PeopleBar, usePeople } from '@/ui/cards'

export const DietPlanView = ({ p }: { p: DietPlan }) => (
  <Card>
    <T v="h2">{p.title}</T><T v="small" c={C.sub}>{p.goal} · {num(p.dailyCalories)} kcal a day{'\n'}{fmtDay(p.startDate)} to {fmtDay(p.endDate)}{p.doctor ? `\nBy ${p.doctor.name}, ${p.doctor.qualification}` : ''}</T>
    {p.meals.map((m, i) => <View key={i} style={{ gap: 4 }}><Divider /><Row between style={{ marginTop: 6 }}><T v="h3">{m.name}</T><T v="small" c={C.sub}>{m.time} · {m.calories} kcal</T></Row>{m.items.map((x, k) => <T key={k} v="small">• {x}</T>)}</View>)}
    {p.guidelines.length > 0 && <><Divider /><T v="h3">Keep in mind</T>{p.guidelines.map((g, i) => <T key={i} v="small">• {g}</T>)}</>}
  </Card>
)
export default function DietPlans() {
  const p = usePeople('canManageHealth')
  const q = useGet<DietPlan[]>(p.who ? `/health/${p.who.id}/diet-plans` : null)
  return (
    <Screen title="Diet plans"><PeopleBar {...p} />
      <Q q={q} empty={<Empty icon="food-apple-outline" title="No diet plan yet" body="A dietitian can write one for you after an appointment." action="Find a dietitian" onAction={() => go('/consult?kind=DIETITIAN')} />}>{(l) => <>{l.map((x) => <DietPlanView key={x.id} p={x} />)}<Disclaimer /></>}</Q>
    </Screen>
  )
}
