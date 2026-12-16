import { View } from 'react-native'
import { fmtDate } from '@/lib/format'
import { C } from '@/lib/theme'
import type { ReportRow } from '@/lib/types'
import { Button, Card, Empty, Icon, Pill, Q, Row, Screen, T, go, useGet } from '@/ui'
import { PeopleBar, usePeople } from '@/ui/cards'

export default function Reports() {
  const p = usePeople('canViewReports'), q = useGet<ReportRow[]>(p.who ? `/reports?memberId=${p.who.id}` : null)
  return (
    <Screen title="Reports"><PeopleBar {...p} />
      <Button kind="soft" icon="chart-line" label="See changes over time" onPress={() => go('/trends')} />
      <Q q={q} empty={<Empty icon="file-document-outline" title="No reports yet" body="Reports appear here as soon as the lab releases them." action="Book a test" onAction={() => go('/packages')} />}>{(l) => l.map((r) => (
        <Card key={r.id} onPress={() => go(`/report/${r.id}`)} label={`${r.title}, ${fmtDate(r.collectedAt)}`}>
          <Row between top><View style={{ flex: 1 }}><T v="h3">{r.title}</T><T v="small" c={C.sub}>{fmtDate(r.collectedAt)} · {r.laboratory.name}</T></View><Icon name="chevron-right" color={C.faint} /></Row>
          <Row gap={6} wrap>{r.counts.low + r.counts.high > 0 ? <Pill tone="warning" icon="alert-circle-outline" label={`${r.counts.low + r.counts.high} of ${r.counts.total} outside range`} /> : <Pill tone="success" icon="check" label="All in range" />}{r.isDemo && <Pill icon="flask-outline" label="Demo data" />}</Row>
        </Card>
      ))}</Q>
    </Screen>
  )
}
