import { View } from 'react-native'
import { fmtDate } from '@/lib/format'
import { useCart } from '@/lib/store'
import { C } from '@/lib/theme'
import type { Coupon } from '@/lib/types'
import { Button, Card, Empty, Pill, Q, Row, Screen, T, go, useGet } from '@/ui'
import { toast } from '@/ui/dialog'

export default function Offers() {
  const q = useGet<Coupon[]>('/bookings/coupons'), cart = useCart()
  return (
    <Screen title="Offers">
      <Q q={q} empty={<Empty icon="ticket-percent-outline" title="No offers right now" />}>{(l) => l.map((c) => (
        <Card key={c.id}>
          <Row between top><View style={{ flex: 1 }}><T v="h2">{c.title}</T><T v="small" c={C.sub}>{c.description}</T></View>{c.personal && <Pill tone="success" label="Just for you" />}</Row>
          <Row between><View><T v="h3" style={{ letterSpacing: 1 }}>{c.code}</T><T v="small" c={C.sub}>Until {fmtDate(c.endsAt)}</T></View><Button small kind="soft" label={cart.coupon === c.code ? 'In your cart' : 'Use'} disabled={!!c.problem || cart.coupon === c.code} onPress={() => { cart.setCoupon(c.code); toast(`${c.code} will be applied in your cart`); go(cart.items.length ? '/cart' : '/packages') }} /></Row>
          {c.problem && <T v="small" c={C.danger}>{c.problem}</T>}
        </Card>
      ))}</Q>
    </Screen>
  )
}
