import { useQuery } from '@tanstack/react-query'
import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { formatMoney, istDateKey } from '@glocal-health/shared'
import { api, qs } from '@/lib/api'
import { fmtSlot } from '@/lib/format'
import { usePlaceOrder } from '@/lib/order'
import { C } from '@/lib/theme'
import type { ItemDetail, Prescription, Quote, Slot } from '@/lib/types'
import { Button, Card, Check, Empty, Note, Q, Screen, Section, T, go, useGet } from '@/ui'
import { Bill } from '@/ui/bill'
import { PeopleBar, SlotPicker, useMe, usePeople } from '@/ui/cards'

interface Centre { id: string; name: string; address: string; city: string; openingHours: string; price: number; km: number | null }
export default function BookScan() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const item = useGet<ItemDetail>(`/catalog/tests/${slug}`), t = item.data, me = useMe().data?.profile, p = usePeople('canBook')
  const centres = useGet<Centre[]>(t ? `/catalog/centres${qs({ testId: t.id, lat: me?.lat, lng: me?.lng })}` : null)
  const rx = useGet<Prescription[]>('/prescriptions')
  const [centre, setCentre] = useState<string | null>(null), [day, setDay] = useState(istDateKey()), [slot, setSlot] = useState<Slot | null>(null), [doc, setDoc] = useState<string | null>(null), [method, setMethod] = useState<'ONLINE' | 'CASH'>('ONLINE')
  const place = usePlaceOrder()
  const body = { type: 'CENTRE_VISIT', items: [{ kind: 'TEST', id: t?.id, memberIds: [p.who?.id] }], laboratoryId: centre ?? undefined }
  const q = useQuery({ queryKey: ['quote', body], queryFn: () => api.post<Quote>('/bookings/quote', body), enabled: !!t && !!centre && !!p.who, staleTime: 0 })
  const files = rx.data?.filter((x) => x.status !== 'REJECTED') ?? []
  const missing = !centre ? 'Choose a centre' : !slot ? 'Choose a time' : t?.requiresPrescription && !doc ? 'Add your prescription' : null
  return (
    <Screen title={t?.name ?? 'Book a scan'} footer={<>{slot && <T v="small" c={C.sub} center>{fmtSlot(slot.startAt, slot.endAt)}</T>}<Button label={missing ?? (q.data ? (method === 'ONLINE' ? `Pay ${formatMoney(q.data.total)}` : `Confirm, pay ${formatMoney(q.data.total)} at the centre`) : 'Getting the price…')} disabled={!!missing || !q.data} onPress={() => place({ ...body, slotId: slot?.id, paymentMethod: method, prescriptionId: doc ?? undefined, expectedTotal: q.data?.total })} /></>}>
      <Q q={item} rows={1}>{(x) => <Note icon="information-outline">{x.preparation}</Note>}</Q>
      <Section title="Who is it for?"><PeopleBar {...p} />{p.people.length === 1 && <T>{p.who?.fullName}</T>}</Section>
      <Section title="Choose a centre">
        <Q q={centres} empty={<Empty icon="hospital-building" title="No centre offers this yet" />}>{(l) => <Card>{l.map((c) => <Check key={c.id} radio label={`${c.name} · ${formatMoney(c.price)}`} body={`${c.address}, ${c.city}\n${c.openingHours}${c.km != null ? ` · about ${c.km} km away` : ''}`} on={c.id === centre} onPress={() => { setCentre(c.id); setSlot(null) }} />)}</Card>}</Q>
      </Section>
      {centre && <Section title="When?"><SlotPicker day={day} onDay={setDay} value={slot?.id ?? null} onPick={setSlot} laboratoryId={centre} /></Section>}
      {t?.requiresPrescription && <Section title="Prescription" action="Upload" onAction={() => go('/prescriptions')}><T v="small" c={C.sub}>This scan needs a doctor’s prescription.</T><Q q={rx} rows={1}>{() => files.length ? <Card>{files.map((f) => <Check key={f.id} radio label={f.fileName} body={f.status === 'REVIEWED' ? 'Reviewed by our team' : 'Waiting for review'} on={f.id === doc} onPress={() => setDoc(f.id)} />)}</Card> : <Button kind="soft" icon="file-upload-outline" label="Upload a prescription" onPress={() => go('/prescriptions')} />}</Q></Section>}
      <Section title="Payment"><Card><Check radio label="Online" body="UPI, card or net banking" on={method === 'ONLINE'} onPress={() => setMethod('ONLINE')} /><Check radio label="At the centre" body="Pay when you arrive" on={method === 'CASH'} onPress={() => setMethod('CASH')} /></Card></Section>
      {q.isError && <Note tone="danger">{q.error.message}</Note>}
      {q.data && <Bill b={q.data} home={false} plan={q.data.planName} />}
    </Screen>
  )
}
