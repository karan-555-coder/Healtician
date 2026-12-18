import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { MODALITIES, formatMoney, type ModalityKey } from '@glocal-health/shared'
import { plural } from '@/lib/format'
import { C } from '@/lib/theme'
import type { ItemDetail } from '@/lib/types'
import { Button, Card, HScroll, Icon, IconTile, ListRow, Note, Pill, Q, Row, Screen, Section, T, go, useGet } from './index'
import { ItemCard, Price, useAdd } from './cards'

export const ItemDetailScreen = ({ kind }: { kind: 'tests' | 'packages' }) => {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const q = useGet<ItemDetail>(`/catalog/${kind}/${slug}`), cart = useAdd(), d = q.data, on = d && cart.has(d.id)
  return (
    <Screen title={kind === 'tests' ? 'Test details' : 'Package details'} footer={d && (d.modality
      ? <Button label={`Book this scan from ${formatMoney(d.discountedPrice)}`} onPress={() => go(`/scan/${d.slug}`)} />
      : <Row><View style={{ flex: 1 }}><Button kind={on ? 'outline' : 'soft'} icon={on ? 'check' : 'plus'} label={on ? 'In your cart' : 'Add to cart'} onPress={() => cart.toggle(d)} /></View><View style={{ flex: 1 }}><Button label="Book now" onPress={() => { if (!on) cart.toggle(d); go('/cart') }} /></View></Row>)}>
      <Q q={q}>{(x) => {
        const groups = [...new Set(x.parameters.map((p) => p.group))]
        return (
          <>
            <Card>
              <Row top gap={14}><IconTile icon={x.category.icon} color={x.category.color} size={56} /><View style={{ flex: 1, gap: 4 }}><T v="h1" style={{ fontSize: 22, lineHeight: 29 }}>{x.name}</T><T v="small" c={C.sub}>{x.modality ? MODALITIES[x.modality as ModalityKey] : x.category.name}{x.idealFor ? ` · For ${x.idealFor.toLowerCase()}` : ''}</T></View></Row>
              <Price big price={x.discountedPrice} mrp={x.price} />
              {x.modality && <T v="small" c={C.sub}>Lowest centre price. Each centre sets its own.</T>}
              <T>{x.description}</T>
              {x.requiresPrescription && <Pill icon="file-document-outline" tone="warning" label="Needs a prescription" />}
            </Card>
            <Card style={{ gap: 0 }}>
              <ListRow icon="food-off-outline" title={x.fastingHours ? `Fast for ${x.fastingHours} hours` : 'No fasting needed'} body={x.preparation} />
              <ListRow icon="clock-outline" title={`Report in about ${x.turnaroundHours} hours`} body="After the sample is taken" />
              {!x.modality && <ListRow icon="water-outline" title="Sample" body={x.sampleType} />}
            </Card>
            {groups.length > 0 && <Section title={`What it covers: ${plural(x.parameters.length, 'value')}`}><Card>{groups.map((g) => <View key={g} style={{ gap: 4 }}><T v="h3">{g}</T><T v="small" c={C.sub}>{x.parameters.filter((p) => p.group === g).map((p) => p.name).join(', ')}</T></View>)}</Card></Section>}
            <Note icon="information-outline">Do not stop any regular medicine for a test unless your doctor says so.</Note>
            {x.packages.length > 0 && <Section title="Packages that include this"><HScroll>{x.packages.map((i) => <ItemCard key={i.id} i={i} width={300} />)}</HScroll></Section>}
            {x.related.length > 0 && <Section title="You may also want"><HScroll>{x.related.map((i) => <ItemCard key={i.id} i={i} width={290} />)}</HScroll></Section>}
            <Row gap={6} style={{ justifyContent: 'center' }}><Icon name="map-marker-outline" size={16} color={C.sub} /><T v="small" c={C.sub}>{x.modality ? 'Done at a partner centre' : 'Collected at your home'}</T></Row>
          </>
        )
      }}</Q>
    </Screen>
  )
}
