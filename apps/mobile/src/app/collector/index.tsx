import { useState } from 'react'
import { View } from 'react-native'
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONE, formatMoney } from '@glocal-health/shared'
import { api, saveSession } from '@/lib/api'
import { fmtSlot, plural } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Job } from '@/lib/types'
import { Button, Card, Chip, Chips, Empty, Hero, Icon, IconButton, Pill, Q, Row, Screen, T, act, go, useGet } from '@/ui'
import { confirm } from '@/ui/dialog'

interface Info { name: string; employeeCode: string; online: boolean; laboratory: { name: string }; today: { done: number; open: number; cash: number } }
export default function CollectorHome() {
  const me = useGet<Info>('/collector/me', 30_000), [scope, setScope] = useState<'open' | 'done'>('open'), q = useGet<Job[]>(`/collector/jobs?scope=${scope}`, 20_000)
  const leave = async () => { if (await confirm({ title: 'Sign out?', action: 'Sign out' })) { await api.post('/auth/logout').catch(() => {}); await saveSession(null) } }
  return (
    <Screen title="Collections" subtitle={me.data && `${me.data.name}, ${me.data.employeeCode}`} tab right={<IconButton icon="logout" label="Sign out" onPress={leave} />}>
      <Q q={me} rows={1}>{(d) => <Hero><Row between><T v="small" c={C.white}>{d.laboratory.name}</T><Chip label={d.online ? 'Online' : 'Offline'} on={d.online} icon="circle-medium" onPress={() => void act(() => api.post('/collector/online', { online: !d.online }))} /></Row><Row between>{[['Open', d.today.open], ['Done today', d.today.done], ['Cash today', formatMoney(d.today.cash)]].map(([k, v]) => <View key={k}><T v="h1" c={C.white}>{v}</T><T v="small" c={C.white}>{k}</T></View>)}</Row></Hero>}</Q>
      <Chips wrap options={[['open', 'To do'], ['done', 'Last 24 hours']] as const} value={scope} onChange={setScope} />
      <Q q={q} empty={<Empty icon="clipboard-check-outline" title={scope === 'open' ? 'No visits right now' : 'Nothing completed in the last 24 hours'} body={scope === 'open' ? 'New visits appear here by themselves.' : undefined} />}>{(l) => l.map((j) => (
        <Card key={j.id} onPress={() => go(`/collector/job/${j.id}`)} label={`Visit ${j.code}`}><Row between><Pill label={BOOKING_STATUS_LABELS[j.status]} tone={BOOKING_STATUS_TONE[j.status]} />{j.assignmentStatus === 'ASSIGNED' && <Pill tone="warning" label="New" />}</Row><T v="h2">{j.customer.name}</T><T v="small" c={C.sub}>{fmtSlot(j.scheduledStart, j.scheduledEnd)}</T><Row gap={6} top><Icon name="map-marker-outline" size={17} color={C.sub} /><T v="small" c={C.sub} style={{ flex: 1 }}>{[j.addressSnapshot?.line1, j.addressSnapshot?.line2, j.addressSnapshot?.pincode].filter(Boolean).join(', ')}</T></Row><Row gap={6}><Pill icon="test-tube" label={plural(j.samples.length, 'sample')} />{j.cashDue > 0 && <Pill tone="warning" icon="cash" label={`Collect ${formatMoney(j.cashDue)}`} />}</Row></Card>
      ))}</Q>
      {scope === 'open' && <Button kind="outline" icon="refresh" label="Refresh" onPress={() => q.refetch()} />}
    </Screen>
  )
}
