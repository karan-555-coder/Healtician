import { Fragment } from 'react'
import { View } from 'react-native'
import { formatMoney } from '@glocal-health/shared'
import { useCompare } from '@/lib/store'
import { C } from '@/lib/theme'
import type { Item } from '@/lib/types'
import { Button, Card, Empty, Icon, Q, Row, Screen, T, go, useGet } from '@/ui'
import { openItem } from '@/ui/cards'

export default function Compare() {
  const ids = useCompare((s) => s.ids)
  const q = useGet<{ packages: Item[]; rows: { id: string; name: string; group: string; included: boolean[] }[] }>(ids.length >= 2 ? `/catalog/compare?ids=${ids.join(',')}` : null)
  return (
    <Screen title="Compare packages">
      {ids.length < 2 ? <Empty icon="compare-horizontal" title="Choose two or three packages" action="See packages" onAction={() => go('/packages')} /> : <Q q={q}>{(d) => (
        <Card>
          <Row top gap={6}><View style={{ flex: 1.3 }} />{d.packages.map((p) => <View key={p.id} style={{ flex: 1, gap: 4 }}><T v="small" center lines={3}>{p.name}</T><T v="h3" center>{formatMoney(p.discountedPrice)}</T><T v="tiny" c={C.sub} center>{p.parameterCount} values</T></View>)}</Row>
          {d.rows.map((r, i) => (
            <Fragment key={r.id}>
              {r.group !== d.rows[i - 1]?.group && <T v="tiny" c={C.brand} style={{ marginTop: 8 }}>{r.group}</T>}
              <Row gap={6}><T v="small" style={{ flex: 1.3 }}>{r.name}</T>{r.included.map((on, k) => <View key={k} aria-label={`${d.packages[k]!.name}: ${on ? 'included' : 'not included'}`} style={{ flex: 1, alignItems: 'center' }}><Icon name={on ? 'check-circle' : 'minus'} size={18} color={on ? C.success : C.faint} /></View>)}</Row>
            </Fragment>
          ))}
          <Row gap={6} style={{ marginTop: 8 }}><View style={{ flex: 1.3 }} />{d.packages.map((p) => <Button key={p.id} small kind="soft" label="View" style={{ flex: 1, paddingHorizontal: 4 }} onPress={() => openItem(p)} />)}</Row>
        </Card>
      )}</Q>}
    </Screen>
  )
}
