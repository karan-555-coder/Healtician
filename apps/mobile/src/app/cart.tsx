import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { useState } from 'react'
import { View } from 'react-native'
import { PRICING, formatMoney } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { useCart } from '@/lib/store'
import { C } from '@/lib/theme'
import type { Quote } from '@/lib/types'
import { Button, Card, Chip, Empty, Field, Icon, IconButton, Note, Q, Row, Screen, Section, T, go } from '@/ui'
import { Bill } from '@/ui/bill'
import { firstName, openItem, usePeople } from '@/ui/cards'

export const useCartQuote = (printedCopy = false) => {
  const { items, coupon } = useCart()
  const body = { type: 'HOME_COLLECTION', items: items.map(({ kind, id, memberIds }) => ({ kind, id, memberIds })), couponCode: coupon ?? undefined, printedCopy }
  return { body, q: useQuery({ queryKey: ['quote', body], queryFn: () => api.post<Quote>('/bookings/quote', body), enabled: items.length > 0, placeholderData: keepPreviousData, staleTime: 0 }) }
}
export default function Cart() {
  const cart = useCart(), { people } = usePeople('canBook'), { q } = useCartQuote()
  const [code, setCode] = useState('')
  if (!cart.items.length) return <Screen title="Cart"><Empty icon="cart-outline" title="Your cart is empty" body="Add a test or a package to get started." action="Browse packages" onAction={() => go('/packages')} /></Screen>
  const d = q.isError ? undefined : q.data
  const short = d ? PRICING.freeCollectionFrom - (d.total - d.collectionFee - d.printFee - d.tax) : 0
  return (
    <Screen title="Cart" footer={<Button label={d ? `Choose address and time · ${formatMoney(d.total)}` : 'Choose address and time'} disabled={!d || q.isFetching} onPress={() => go('/checkout')} />}>
      {cart.items.map((i) => {
        const lines = d?.lines.filter((l) => l.itemId === i.id) ?? []
        return (
          <Card key={i.id}>
            <Row between top><View style={{ flex: 1 }}><T v="h3">{i.name}</T><T v="small" c={C.sub}>{lines[0] ? `${formatMoney(lines[0].price)} each${lines.length > 1 ? ` × ${lines.length}` : ''}` : ' '}</T></View><IconButton icon="trash-can-outline" label={`Remove ${i.name}`} color={C.danger} onPress={() => cart.remove(i.id)} /></Row>
            <T v="small" c={C.sub}>Who is this for?</T>
            <Row wrap gap={8}>{people.map((m) => <Chip key={m.id} label={firstName(m)} icon={i.memberIds.includes(m.id) ? 'check' : 'account'} on={i.memberIds.includes(m.id)} onPress={() => cart.toggleMember(i.id, m.id)} />)}<Chip icon="plus" label="Add person" onPress={() => go('/family')} /></Row>
            <Button small kind="outline" label="Details" onPress={() => openItem(i)} style={{ alignSelf: 'flex-start' }} />
          </Card>
        )
      })}
      <Section title="Coupon" action="See offers" onAction={() => go('/offers')}>
        {cart.coupon ? <Card><Row between><Row gap={8} style={{ flex: 1 }}><Icon name="ticket-percent" color={d?.couponError ? C.danger : C.success} /><View style={{ flex: 1 }}><T v="h3">{cart.coupon}</T><T v="small" c={d?.couponError ? C.danger : C.success}>{d?.couponError ?? (d?.coupon ? `${d.coupon.title}. You save ${formatMoney(d.couponDiscount)}.` : 'Checking…')}</T></View></Row><Button small kind="outline" label="Remove" onPress={() => cart.setCoupon(null)} /></Row></Card>
          : <Row style={{ alignItems: 'flex-end' }}><View style={{ flex: 1 }}><Field label="Have a code?" value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={24} /></View><Button kind="soft" label="Apply" disabled={!code.trim()} onPress={() => { cart.setCoupon(code.trim().toUpperCase()); setCode('') }} /></Row>}
      </Section>
      <Q q={q} rows={1}>{(x) => (
        <>
          {q.isError && <Note tone="danger">{q.error.message}</Note>}
          {x.fastingHours > 0 && <Note icon="food-off-outline">Do not eat for {x.fastingHours} hours before the visit. Plain water is fine.</Note>}
          {x.collectionFee > 0 && short > 0 && <Note icon="truck-fast-outline">Add {formatMoney(short)} more for free home collection.</Note>}
          <Bill b={x} home plan={x.planName} coupon={x.coupon?.code} />
        </>
      )}</Q>
    </Screen>
  )
}
