import { formatMoney } from '@glocal-health/shared'
import { View } from 'react-native'
import { api } from '@/lib/api'
import { fmtDate, plural } from '@/lib/format'
import { checkout } from '@/lib/pay'
import { C } from '@/lib/theme'
import { Button, Card, Icon, Note, Q, Row, Screen, Section, T, act, useGet } from '@/ui'
import { useMe } from '@/ui/cards'

interface Plan { id: string; name: string; description: string; price: number; months: number; discountPercent: number; benefits: string[] }
export default function Plans() {
  const q = useGet<Plan[]>('/catalog/plans'), me = useMe().data, mine = useGet<{ id: string; status: string; startsAt: string | null; endsAt: string | null; plan: Plan }[]>('/subscriptions').data ?? []
  return (
    <Screen title="Member plans">
      {me?.plan ? <Note tone="success" icon="check-circle-outline">You have {me.plan.name} until {fmtDate(me.plan.endsAt)}. {me.plan.discountPercent}% comes off every test automatically.</Note> : <T c={C.sub}>Pay once and save on every test for your whole family.</T>}
      <Q q={q}>{(l) => l.map((p) => (
        <Card key={p.id}><Row between top><View style={{ flex: 1 }}><T v="h2">{p.name}</T><T v="small" c={C.sub}>{p.description}</T></View><View style={{ alignItems: 'flex-end' }}><T v="h2">{formatMoney(p.price)}</T><T v="small" c={C.sub}>{plural(p.months, 'month')}</T></View></Row>
          {p.benefits.map((b) => <Row key={b} gap={8}><Icon name="check" size={18} color={C.success} /><T v="small">{b}</T></Row>)}
          <Button kind={me?.plan ? 'soft' : 'primary'} label={me?.plan ? `Buy ${p.name} again` : `Get ${p.name}`} onPress={async () => { const r = await act(() => api.post('/subscriptions', { planId: p.id })); if (r) await checkout(r) }} /></Card>
      ))}</Q>
      <T v="small" c={C.sub}>Plans do not renew by themselves.</T>
      {mine.length > 0 && <Section title="Your plans"><Card>{mine.map((s) => <Row key={s.id} between><T v="h3">{s.plan.name}</T><T v="small" c={C.sub}>{s.startsAt && s.endsAt ? `${fmtDate(s.startsAt)} – ${fmtDate(s.endsAt)}` : s.status}</T></Row>)}</Card></Section>}
    </Screen>
  )
}
