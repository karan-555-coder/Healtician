import { BOOKING_STATUS_LABELS, timelineFor } from '@glocal-health/shared'
import { View } from 'react-native'
import { C } from '@/lib/theme'
import type { BookingRow } from '@/lib/types'
import { Button, Empty, Q, Screen, T, go, useGet } from '@/ui'
import { BookingCard } from '@/ui/cards'

export default function Track() {
  const q = useGet<{ items: BookingRow[] }>('/bookings?scope=active&limit=50', 20_000)
  return (
    <Screen title="Track" tab>
      <Q q={q}>{({ items }) => items.length ? <>{items.map((b) => {
        const steps = timelineFor(b.type), at = steps.indexOf(b.status)
        return (
          <View key={b.id} style={{ gap: 8 }}>
            <BookingCard b={b} />
            <View aria-label={`Step ${at + 1} of ${steps.length}: ${BOOKING_STATUS_LABELS[b.status]}`} style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 4 }}>{steps.map((s, i) => <View key={s} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= at ? C.brand : C.line }} />)}</View>
            {(b.status === 'COLLECTOR_EN_ROUTE' || b.status === 'COLLECTOR_ARRIVED') && <Button icon="map-marker-path" label="Follow on the map" onPress={() => go(`/tracking/${b.id}`)} />}
          </View>
        )
      })}</> : <Empty icon="map-marker-check-outline" title="Nothing to track" body="When you book a test, you can follow it here from your door to your report." action="Browse packages" onAction={() => go('/packages')} />}</Q>
      <Button kind="outline" label="Past bookings" onPress={() => go('/bookings?scope=past')} />
      <T v="small" c={C.sub} center>This page refreshes by itself.</T>
    </Screen>
  )
}
