import { router, useLocalSearchParams } from 'expo-router'
import type { BookingRow } from '@/lib/types'
import { Chips, Empty, Q, Screen, go, useGet } from '@/ui'
import { BookingCard } from '@/ui/cards'

export default function Bookings() {
  const scope = useLocalSearchParams<{ scope?: string }>().scope === 'past' ? 'past' : 'active'
  const q = useGet<{ items: BookingRow[] }>(`/bookings?scope=${scope}&limit=50`)
  return (
    <Screen title="Bookings">
      <Chips wrap options={[['active', 'Active'], ['past', 'Past']] as const} value={scope} onChange={(s) => router.setParams({ scope: s })} />
      <Q q={q}>{({ items }) => items.length ? items.map((b) => <BookingCard key={b.id} b={b} />) : <Empty icon="calendar-blank-outline" title={scope === 'active' ? 'No active bookings' : 'No past bookings'} action="Browse packages" onAction={() => go('/packages')} />}</Q>
    </Screen>
  )
}
