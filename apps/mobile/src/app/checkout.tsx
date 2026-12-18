import { Redirect } from 'expo-router'
import { useState } from 'react'
import { PRICING, formatMoney, istDateKey } from '@glocal-health/shared'
import { usePlaceOrder } from '@/lib/order'
import { useCart } from '@/lib/store'
import { fmtSlot, fmtWhen } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Address, Slot } from '@/lib/types'
import { Button, Card, Check, Empty, Field, Note, Q, Screen, Section, T, go, useGet } from '@/ui'
import { Bill } from '@/ui/bill'
import { SlotPicker } from '@/ui/cards'
import { useCartQuote } from './cart'

export default function Checkout() {
  const [printed, setPrinted] = useState(false)
  const { body, q } = useCartQuote(printed), clear = useCart((s) => s.clear)
  const addresses = useGet<Address[]>('/addresses')
  const [picked, setPicked] = useState<string | null>(null), [day, setDay] = useState(istDateKey()), [slot, setSlot] = useState<Slot | null>(null)
  const [method, setMethod] = useState<'ONLINE' | 'CASH'>('ONLINE'), [notes, setNotes] = useState(''), [busy, setBusy] = useState(false)
  const place = usePlaceOrder(clear)
  const address = addresses.data?.find((a) => a.id === picked) ?? addresses.data?.[0]
  const area = useGet<{ serviceable: boolean }>(address ? `/catalog/serviceability/${address.pincode}` : null).data
  if (!body.items.length && !busy) return <Redirect href="/cart" />
  const d = q.isError ? undefined : q.data
  const confirm = async () => { setBusy(true); await place({ ...body, addressId: address?.id, slotId: slot?.id, paymentMethod: method, notes: notes.trim() || undefined, expectedTotal: d?.total }); setBusy(false) }
  return (
    <Screen title="Address and time" footer={<><T v="small" c={C.sub} center>{slot ? fmtSlot(slot.startAt, slot.endAt) : 'Choose a time to continue'}</T><Button label={!d ? 'Getting the price…' : method === 'ONLINE' ? `Pay ${formatMoney(d.total)}` : `Confirm, pay ${formatMoney(d.total)} in cash`} disabled={!slot || !d || q.isFetching || !!d.couponError} onPress={confirm} /></>}>
      <Section title="Where should we come?" action="Add or edit" onAction={() => go('/addresses')}>
        <Q q={addresses} rows={1} empty={<Empty icon="map-marker-plus-outline" title="Add an address" action="Add address" onAction={() => go('/addresses')} />}>{(l) => <Card>{l.map((a) => <Check key={a.id} radio label={a.label} body={[a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(', ')} on={a.id === address?.id} onPress={() => { setPicked(a.id); setSlot(null) }} />)}</Card>}</Q>
      </Section>
      {address && (area?.serviceable === false
        ? <Note tone="danger" icon="map-marker-off-outline">We do not collect samples in {address.pincode} yet. Please choose another address.</Note>
        : area && <Section title="When?"><SlotPicker day={day} onDay={setDay} value={slot?.id ?? null} onPick={setSlot} pincode={address.pincode} /></Section>)}
      <Section title="How would you like to pay?"><Card><Check radio label="Online" body="UPI, card or net banking" on={method === 'ONLINE'} onPress={() => setMethod('ONLINE')} /><Check radio label="Cash to the collector" body="Pay when your sample is taken" on={method === 'CASH'} onPress={() => setMethod('CASH')} /></Card></Section>
      <Section title="Your report"><Card>
        {slot && d && <T>Expected: {fmtWhen(new Date(new Date(slot.endAt).getTime() + d.turnaroundHours * 3600_000).toISOString())}. You read it in the app.</T>}
        <Check label={`Also post a printed copy for ${formatMoney(PRICING.printedCopyFee)}`} body="Sent to the collection address after the report is ready" on={printed} onPress={() => setPrinted(!printed)} />
      </Card></Section>
      <Field label="Note for the collector (optional)" value={notes} onChangeText={setNotes} maxLength={300} placeholder="Gate code, parking, fear of needles" />
      {d?.couponError && <Note tone="danger">{d.couponError}. Remove the coupon in your cart to continue.</Note>}
      <Q q={q} rows={1}>{(x) => <Bill b={x} home plan={x.planName} coupon={x.coupon?.code} />}</Q>
    </Screen>
  )
}
