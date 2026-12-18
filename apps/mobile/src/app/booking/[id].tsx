import * as Clipboard from 'expo-clipboard'
import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Platform, Share, View } from 'react-native'
import { BOOKING_STATUS_LABELS, COLD_BOX, coldBoxOk, BOOKING_STATUS_TONE, CUSTOMER_CANCELLABLE, RESCHEDULABLE, formatMoney, istDateKey, timelineFor } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { fmtSlot, fmtTime, fmtWhen, title } from '@/lib/format'
import { useWatch } from '@/lib/live'
import { checkout, openUrl } from '@/lib/pay'
import { useCart } from '@/lib/store'
import { C } from '@/lib/theme'
import type { Booking, Slot } from '@/lib/types'
import { Button, Card, Field, Icon, IconButton, IconTile, Note, Pill, Q, Row, Screen, Section, T, act, go, useGet } from '@/ui'
import { Bill } from '@/ui/bill'
import { SlotPicker, Stars } from '@/ui/cards'
import { askText, confirm, toast } from '@/ui/dialog'
import { PaymentRow } from '@/ui/payment-row'

const Timeline = ({ b }: { b: Booking }) => {
  const steps = timelineFor(b.type), at = steps.indexOf(b.status)
  // A step can repeat (a new collector, a fresh sample), so the latest time counts.
  const when = (s: string) => b.history.filter((h) => h.status === s).at(-1)?.createdAt
  return (
    <Card style={{ gap: 0 }}>{steps.map((s, i) => {
      const done = i <= at, t = when(s)
      return (
        <Row key={s} top gap={12}>
          <View style={{ alignItems: 'center' }}><Icon name={done ? 'check-circle' : 'circle-outline'} size={22} color={done ? C.brand : C.line} />{i < steps.length - 1 && <View style={{ width: 2, height: 22, backgroundColor: i < at ? C.brand : C.line }} />}</View>
          <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><T v="h3" c={done ? C.ink : C.faint}>{BOOKING_STATUS_LABELS[s]}</T>{done && t && <T v="small" c={C.sub}>{fmtWhen(t)}</T>}</View>
        </Row>
      )
    })}</Card>
  )
}
const Reschedule = ({ b, done }: { b: Booking; done: () => void }) => {
  const [day, setDay] = useState(istDateKey()), [slot, setSlot] = useState<Slot | null>(null)
  return (
    <Card><T v="h2">Choose a new time</T><SlotPicker day={day} onDay={setDay} value={slot?.id ?? null} onPick={setSlot} laboratoryId={b.laboratoryId} />
      <Button label={slot ? `Move to ${fmtSlot(slot.startAt, slot.endAt)}` : 'Choose a time'} disabled={!slot} onPress={async () => { if (await act(() => api.post(`/bookings/${b.id}/reschedule`, { slotId: slot!.id }), 'Your booking has moved')) done() }} /><Button kind="outline" label="Keep the current time" onPress={done} /></Card>
  )
}
const Rate = ({ id }: { id: string }) => {
  const [n, setN] = useState(0), [comment, setComment] = useState('')
  return <Card><T v="h2">How was the visit?</T><Stars value={n} onChange={setN} />{n > 0 && <><Field label="Anything to add? (optional)" value={comment} onChangeText={setComment} maxLength={400} /><Button label="Send rating" onPress={() => act(() => api.post(`/bookings/${id}/rate`, { rating: n, comment: comment.trim() || undefined }), 'Thank you for rating')} /></>}</Card>
}
export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  useWatch(id)
  const q = useGet<Booking>(`/bookings/${id}`, 20_000)
  const [moving, setMoving] = useState(false)
  const pay = async () => { const p = await act(() => api.post(`/bookings/${id}/pay`)); if (p) await checkout(p) }
  const cash = async () => { if (await confirm({ title: 'Pay in cash instead?', body: 'Your booking is confirmed now and you pay at the visit.', action: 'Pay in cash' })) await act(() => api.post(`/bookings/${id}/pay-cash`), 'Your booking is confirmed') }
  const askPayer = async () => {
    const p = await act(() => api.post<{ url: string; amount: number; until: string | null }>(`/bookings/${id}/pay-link`))
    if (!p) return
    const message = `Please pay ${formatMoney(p.amount)} for my lab test${p.until ? ` before ${fmtTime(p.until)}` : ''}: ${p.url}`
    if (Platform.OS === 'web') { await Clipboard.setStringAsync(message); toast('Message with the payment link copied. Send it to the person who pays.') } else await Share.share({ message })
  }
  const takeOff = async (m: { id: string; fullName: string }) => {
    const reason = await askText({ title: `Take ${m.fullName} off?`, body: 'The others stay on the booking. Anything paid for this person is refunded.', input: 'Reason', action: 'Take off', danger: true })
    if (reason) await act(() => api.post(`/bookings/${id}/cancel-member`, { memberId: m.id, reason }), `${m.fullName} was taken off`)
  }
  const again = (b: Booking) => {
    const cart = useCart.getState()
    cart.clear()
    for (const i of b.items.filter((x) => !x.cancelledAt)) {
      const item = i.test ?? i.package, itemId = i.testId ?? i.packageId
      if (!item || !itemId) continue
      const inCart = useCart.getState().items.find((x) => x.id === itemId)
      if (!inCart) cart.add({ kind: i.testId ? 'TEST' : 'PACKAGE', id: itemId, slug: item.slug, name: i.name }, i.member.id)
      else if (!inCart.memberIds.includes(i.member.id)) cart.toggleMember(itemId, i.member.id)
    }
    go('/cart')
  }
  const cancel = async () => {
    const reason = await askText({ title: 'Cancel this booking?', body: 'Anything you paid online is refunded to the same account.', input: 'Reason', action: 'Cancel booking', danger: true })
    if (reason) await act(() => api.post(`/bookings/${id}/cancel`, { reason }), 'Booking cancelled')
  }
  return (
    <Screen title="Booking" subtitle={q.data?.code} right={<IconButton icon="face-agent" label="Get help" onPress={() => go('/support')} />}>
      <Q q={q}>{(b) => {
        const home = b.type === 'HOME_COLLECTION', live = b.status === 'COLLECTOR_EN_ROUTE' || b.status === 'COLLECTOR_ARRIVED'
        const active = b.items.filter((i) => !i.cancelledAt), people = [...new Map(active.map((i) => [i.member.id, i.member])).values()]
        const canLeave = people.length > 1 && b.status !== 'PENDING_PAYMENT' && CUSTOMER_CANCELLABLE.includes(b.status)
        const prep = active.map((i) => i.test ?? i.package).filter((x) => !!x).sort((x, y) => y.fastingHours - x.fastingHours)[0]
        return (
          <>
            <Card>
              <Row between><Pill label={BOOKING_STATUS_LABELS[b.status]} tone={BOOKING_STATUS_TONE[b.status]} /><T v="small" c={C.sub}>{home ? 'Home visit' : 'Centre visit'}</T></Row>
              <T v="h2">{fmtSlot(b.scheduledStart, b.scheduledEnd)}</T>
              <T v="small" c={C.sub}>{b.addressSnapshot ? [b.addressSnapshot.line1, b.addressSnapshot.line2, b.addressSnapshot.city, b.addressSnapshot.pincode].filter(Boolean).join(', ') : `${b.laboratory.name}, ${b.laboratory.address}, ${b.laboratory.city}`}</T>
              {!home && b.status !== 'CANCELLED' && <Button small kind="soft" icon="directions" label="Directions" onPress={() => act(() => openUrl(`https://www.google.com/maps/dir/?api=1&destination=${b.laboratory.lat},${b.laboratory.lng}`))} />}
            </Card>
            {b.status === 'PENDING_PAYMENT' && <><Note tone="warning" icon="clock-outline">We are holding this time{b.holdExpiresAt ? ` until ${fmtTime(b.holdExpiresAt)}` : ''}. Pay to confirm it.</Note><Button label={`Pay ${formatMoney(b.total)}`} onPress={pay} /><Button kind="soft" icon="account-cash-outline" label="Ask someone else to pay" onPress={askPayer} /><Button kind="outline" label={home ? 'Pay the collector in cash' : 'Pay at the centre'} onPress={cash} /></>}
            {b.cancelReason && <Note tone="danger" icon="close-circle-outline">Cancelled: {b.cancelReason}</Note>}
            {b.reports.map((r) => <Button key={r.id} icon="file-document-outline" label={`Open report: ${r.title}`} onPress={() => go(`/report/${r.id}`)} />)}
            {live && <Button icon="map-marker-path" label="Follow on the map" onPress={() => go(`/tracking/${b.id}`)} />}
            {b.collector && <Card><Row gap={14}><IconTile icon="account-heart-outline" size={50} /><View style={{ flex: 1 }}><T v="h3">{b.collector.name}</T><T v="small" c={C.sub}>{[b.collector.certification, b.collector.vehicle, b.collector.employeeCode].filter(Boolean).join(' · ')}{b.collector.ratingCount ? `\nRated ${b.collector.rating.toFixed(1)} of 5` : ''}</T></View>{b.collector.phone && b.status.startsWith('COLLECTOR') && <IconButton icon="phone" label="Call the collector" color={C.brand} onPress={() => void act(() => openUrl(`tel:+91${b.collector!.phone}`))} />}</Row></Card>}
            {home && b.status.startsWith('COLLECTOR') && <Card style={{ alignItems: 'center', backgroundColor: C.brandSoft }}><T v="small">Collection code</T><T v="h1" style={{ letterSpacing: 10, fontSize: 32, lineHeight: 40 }}>{b.collectionCode}</T><T v="small" c={C.sub} center>Read it to the collector only after your sample is taken and labelled.</T></Card>}
            {b.reportDueAt && b.status !== 'CANCELLED' && b.status !== 'REPORT_READY' && b.status !== 'PENDING_PAYMENT' && <Note icon="clock-outline">{new Date(b.reportDueAt) > new Date() ? `Report expected: ${fmtWhen(b.reportDueAt)}.` : 'Your report needs more time than we planned. We will tell you when it is ready.'}</Note>}
            {b.printFee > 0 && b.status === 'REPORT_READY' && <Note icon="email-fast-outline">{b.printSentAt ? `Your printed report is in the post (${fmtWhen(b.printSentAt)}). Tracking number: ${b.printTracking}.` : 'We are preparing your printed report for the post.'}</Note>}
            {b.samples.filter((s) => s.rejectionReason && s.status === 'PENDING').map((s) => <Note key={s.id} tone="warning">The {s.sampleType.toLowerCase()} sample needs to be taken again: {s.rejectionReason}</Note>)}
            {prep && ['CONFIRMED', 'COLLECTOR_ASSIGNED', 'PENDING_PAYMENT'].includes(b.status) && <Note icon="food-off-outline">{prep.preparation}</Note>}
            {b.status !== 'CANCELLED' && b.status !== 'PENDING_PAYMENT' && <Section title="Progress"><Timeline b={b} />{b.boxId && b.boxTempCollected != null && <T v="small" c={C.sub}>Your samples travelled in cold box {b.boxId}. It read {b.boxTempCollected} °C at pickup{b.boxTempReceived != null ? ` and ${b.boxTempReceived} °C at the laboratory` : ''}.{b.boxTempReceived != null && !coldBoxOk(b.boxTempReceived) ? ` That is outside our usual ${COLD_BOX.min} to ${COLD_BOX.max} °C, so the laboratory reviewed it before going on.` : ''}</T>}</Section>}
            {b.rating == null && ['SAMPLE_COLLECTED', 'SAMPLE_RECEIVED', 'TESTING', 'REPORT_READY'].includes(b.status) && <Rate id={b.id} />}
            {b.rating != null && <Card><T v="h3">Your rating</T><Stars value={b.rating} />{b.ratingComment && <T v="small" c={C.sub}>{b.ratingComment}</T>}</Card>}
            <Section title="Tests">{<Card>{b.items.map((i) => <Row key={i.id} between top><View style={{ flex: 1 }}><T v="h3">{i.name}</T><T v="small" c={C.sub}>For {i.member.fullName}</T></View>{i.cancelledAt ? <Pill label="Taken off" tone="neutral" /> : <T v="h3">{formatMoney(i.price)}</T>}</Row>)}</Card>}
              {canLeave && people.map((m) => <Button key={m.id} small kind="outline" icon="account-minus-outline" label={`Take ${m.fullName} off`} onPress={() => takeOff(m)} />)}</Section>
            <Section title="Bill"><Bill b={b} home={home} coupon={b.coupon?.code} /><T v="small" c={C.sub}>{b.paymentMethod === 'CASH' ? 'Cash' : 'Online'} · {title(b.paymentStatus)}</T>{b.payments.filter((p) => p.status !== 'PENDING').map((p) => <PaymentRow key={p.id} p={p} />)}</Section>
            {moving ? <Reschedule b={b} done={() => setMoving(false)} /> : RESCHEDULABLE.includes(b.status) && <Button kind="soft" icon="calendar-edit" label="Change the time" onPress={() => setMoving(true)} />}
            {home && ['REPORT_READY', 'CANCELLED'].includes(b.status) && active.length > 0 && <Button kind="soft" icon="repeat" label="Order these tests again" onPress={() => again(b)} />}
            {CUSTOMER_CANCELLABLE.includes(b.status) && <Button kind="danger" label="Cancel booking" onPress={cancel} />}
          </>
        )
      }}</Q>
    </Screen>
  )
}
