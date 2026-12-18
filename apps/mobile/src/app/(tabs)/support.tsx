import { useState } from 'react'
import { View } from 'react-native'
import { BRAND, ticketSchema } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { ago, title } from '@/lib/format'
import { openUrl } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { BookingRow, Ticket } from '@/lib/types'
import { Button, Card, Chips, Empty, Field, Note, Pill, Q, Row, Screen, Section, T, act, go, useForm, useGet } from '@/ui'

const CATS = (['BOOKING', 'PAYMENT', 'REPORT', 'CONSULTATION', 'TECHNICAL', 'OTHER'] as const).map((c) => [c, title(c)] as const)
export const ticketTone = (s: string) => (s === 'RESOLVED' ? 'success' : s === 'OPEN' ? 'warning' : 'info') as 'success' | 'warning' | 'info'
export default function Support() {
  const q = useGet<Ticket[]>('/tickets'), bookings = useGet<{ items: BookingRow[] }>('/bookings?limit=5').data?.items ?? []
  const [open, setOpen] = useState(false)
  const f = useForm({ subject: '', category: 'BOOKING' as (typeof CATS)[number][0], bookingId: '', message: '' })
  const send = async () => {
    const t = await f.submit(ticketSchema, { ...f.v, bookingId: f.v.bookingId || undefined }, (d) => api.post<Ticket>('/tickets', d), 'We have your message')
    if (t) { setOpen(false); f.setV({ subject: '', category: 'BOOKING', bookingId: '', message: '' }); go(`/support/${t.id}`) }
  }
  return (
    <Screen title="Support" tab>
      <Note tone="danger" icon="ambulance">For a medical emergency call 112, or 108 for an ambulance. We cannot help with emergencies here.</Note>
      <Row gap={10}>
        <Button style={{ flex: 1 }} icon="phone" label="Call us" onPress={() => act(() => openUrl(`tel:${BRAND.supportPhone}`))} />
        <Button style={{ flex: 1 }} kind="soft" icon="email-outline" label="Email" onPress={() => act(() => openUrl(`mailto:${BRAND.supportEmail}`))} />
      </Row>
      <Button kind="outline" icon="robot-happy-outline" label={`Ask ${BRAND.assistant}`} onPress={() => go('/wellio')} />
      {open ? (
        <Card>
          <T v="h2">New request</T>
          <Chips wrap options={CATS} value={f.v.category} onChange={(x) => f.set('category', x)} />
          {bookings.length > 0 && f.v.category !== 'OTHER' && <><T v="small">About a booking? (optional)</T><Chips options={bookings.map((b) => [b.id, b.code] as const)} value={f.v.bookingId} onChange={(x) => f.set('bookingId', x === f.v.bookingId ? '' : x)} /></>}
          <Field label="Subject" {...f.bind('subject')} maxLength={120} />
          <Field label="What happened?" {...f.bind('message')} multiline maxLength={2000} />
          <Button label="Send" onPress={send} /><Button kind="outline" label="Cancel" onPress={() => setOpen(false)} />
        </Card>
      ) : <Button kind="soft" icon="message-plus-outline" label="Write to us" onPress={() => setOpen(true)} />}
      <Section title="Your requests">
        <Q q={q} empty={<Empty icon="message-outline" title="No requests yet" body="Your conversations with support will be here." />}>{(list) => list.map((t) => (
          <Card key={t.id} onPress={() => go(`/support/${t.id}`)} label={t.subject}>
            <Row between top><View style={{ flex: 1 }}><T v="h3">{t.subject}</T><T v="small" c={C.sub} lines={1}>{t.messages[0]?.body}</T></View><Pill label={title(t.status)} tone={ticketTone(t.status)} /></Row>
            <T v="tiny" c={C.sub}>{t.code} · {ago(t.updatedAt)}</T>
          </Card>
        ))}</Q>
      </Section>
    </Screen>
  )
}
