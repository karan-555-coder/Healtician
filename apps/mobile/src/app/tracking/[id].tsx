import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { BOOKING_STATUS_LABELS } from '@glocal-health/shared'
import { ago, fmtTime, plural } from '@/lib/format'
import { useWatch } from '@/lib/live'
import { openUrl } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { Booking, Tracking } from '@/lib/types'
import { Button, Card, DemoNote, Empty, IconTile, Q, Row, Screen, T, act, go, useGet } from '@/ui'
import { Map } from '@/ui/map'

export default function TrackingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  useWatch(id)
  const q = useGet<Tracking>(`/bookings/${id}/tracking`, 10_000), b = useGet<Booking>(`/bookings/${id}`, 20_000).data
  return (
    <Screen title="Live tracking" subtitle={b?.code}>
      <Q q={q}>{(t) => t.status !== 'COLLECTOR_EN_ROUTE' && t.status !== 'COLLECTOR_ARRIVED'
        ? <Empty icon="map-marker-off-outline" title={BOOKING_STATUS_LABELS[t.status]} body="The map is available while your collector is on the way." action="Open booking" onAction={() => go(`/booking/${id}`)} />
        : (
          <>
            <Map label="Map with your address and your collector" height={380} center={t.location ?? t.destination ?? { lat: 28.45, lng: 77.05 }} dest={t.destination} collector={t.location} />
            {t.location?.simulated && <DemoNote text="Simulated movement for the demo. No real collector is travelling." />}
            <Card>
              <T v="h1">{t.status === 'COLLECTOR_ARRIVED' ? 'Your collector is here' : t.eta ? (t.eta.minutes <= 1 ? 'Almost there' : `About ${plural(t.eta.minutes, 'minute')} away`) : 'On the way'}</T>
              {t.status === 'COLLECTOR_EN_ROUTE' && t.eta && <T c={C.sub}>{t.eta.km} km to go, arriving around {fmtTime(new Date(Date.now() + t.eta.minutes * 60_000))}. {t.eta.source === 'estimate' ? 'Estimated from distance, not live traffic.' : ''}</T>}
              {t.location && <T v="small" c={C.sub}>Position updated {ago(t.location.at).toLowerCase()}</T>}
            </Card>
            {b?.collector && <Card><Row gap={14}><IconTile icon="account-heart-outline" size={50} /><View style={{ flex: 1 }}><T v="h3">{b.collector.name}</T><T v="small" c={C.sub}>{b.collector.vehicle ?? b.collector.employeeCode}</T></View></Row>{b.collector.phone && <Button kind="soft" icon="phone" label="Call" onPress={() => act(() => openUrl(`tel:+91${b.collector!.phone}`))} />}</Card>}
            {b && <Card style={{ alignItems: 'center', backgroundColor: C.brandSoft }}><T v="small">Collection code</T><T v="h1" style={{ letterSpacing: 10, fontSize: 32, lineHeight: 40 }}>{b.collectionCode}</T><T v="small" c={C.sub} center>Read it out only after your sample is taken.</T></Card>}
            <Button kind="outline" label="Booking details" onPress={() => go(`/booking/${id}`)} />
          </>
        )}</Q>
    </Screen>
  )
}
