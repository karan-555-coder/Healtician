import { useState } from 'react'
import { View } from 'react-native'
import { FLAG_LABELS } from '@glocal-health/shared'
import { fmtDate } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Trend } from '@/lib/types'
import { Card, Chips, DemoNote, Disclaimer, Empty, Link, Q, Row, Screen, T, go, useGet } from '@/ui'
import { PeopleBar, usePeople } from '@/ui/cards'
import { LineChart } from '@/ui/charts'

export default function Trends() {
  const p = usePeople('canViewReports'), q = useGet<Trend[]>(p.who ? `/reports/trends?memberId=${p.who.id}` : null)
  const [id, setId] = useState<string | null>(null)
  return (
    <Screen title="Changes over time"><PeopleBar {...p} />
      <Q q={q} empty={<Empty icon="chart-line" title="Nothing to compare yet" body="Once you have a report, each value is plotted here." />}>{(l) => {
        const t = l.find((x) => x.parameterId === id) ?? l[0]!
        return (
          <>
            {t.isDemo && <DemoNote />}
            <Chips options={l.map((x) => [x.parameterId, x.name] as const)} value={t.parameterId} onChange={setId} />
            <Card><T v="h2">{t.name}</T><T v="small" c={C.sub}>{t.group}{t.points.length === 1 ? ' · one result so far' : ''}</T><LineChart points={t.points.map((x) => ({ label: fmtDate(x.date), value: x.value }))} unit={t.unit} low={t.refLow} high={t.refHigh} height={210} /></Card>
            <Card>{[...t.points].reverse().map((x) => <Row key={x.reportId} between><View><T v="h3">{x.value} {t.unit}</T><T v="small" c={C.sub}>{fmtDate(x.date)} · {FLAG_LABELS[x.flag]}</T></View><Link label="Open report" onPress={() => go(`/report/${x.reportId}`)} /></Row>)}</Card><Disclaimer />
          </>
        )
      }}</Q>
    </Screen>
  )
}
