import * as Location from 'expo-location'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONE, COLD_BOX, ageFrom, coldBoxOk, collectSchema, formatMoney } from '@glocal-health/shared'
import { api, errorText } from '@/lib/api'
import { fmtSlot, title } from '@/lib/format'
import { useWatch } from '@/lib/live'
import { openUrl } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { Job } from '@/lib/types'
import { Button, Card, Check, Field, Note, Pill, Q, Row, Screen, Section, T, act, useForm, useGet } from '@/ui'
import { askText, toast } from '@/ui/dialog'
import { Map } from '@/ui/map'

/** Sends this phone's position while the trip is open and the collector has switched it on. */
const ShareLocation = ({ id }: { id: string }) => {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!on) return
    let live = true, last = 0, sub: Location.LocationSubscription | undefined
    const fail = (e: unknown) => { if (live) { live = false; setOn(false); toast(errorText(e), 'danger') } }
    void (async () => {
      try {
        if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error('Location is off for this app. Allow it in settings to share your trip.')
        const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 5000 }, ({ coords: c }) => {
          if (!live || Date.now() - last < 4000) return
          last = Date.now()
          void api.post(`/collector/jobs/${id}/location`, { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, heading: c.heading, speed: c.speed }).catch(() => {}) // The next position replaces a lost one.
        })
        if (live) sub = s
        else s.remove()
      } catch (e) { fail(e) }
    })()
    return () => { live = false; sub?.remove() }
  }, [on, id])
  return <Card><Check label="Share my location with the customer" body="Only during this trip, and only while this screen is open." on={on} onPress={() => setOn(!on)} /></Card>
}
const Collect = ({ j }: { j: Job }) => {
  const todo = j.samples.filter((s) => s.status === 'PENDING')
  const f = useForm({ code: '', boxId: '', boxTempC: '', cashReceived: false, codes: {} as Record<string, string> })
  const temp = f.v.boxTempC.trim() ? Number(f.v.boxTempC.replace(',', '.')) : NaN
  const save = async () => { if (await f.submit(collectSchema, { code: f.v.code, boxId: f.v.boxId, boxTempC: Number.isFinite(temp) ? temp : undefined, cashReceived: f.v.cashReceived, samples: todo.map((s) => ({ sampleId: s.id, barcode: f.v.codes[s.id] ?? '' })) }, (d) => api.post(`/collector/jobs/${j.id}/collect`, d), 'Samples collected')) router.dismissTo('/collector' as '/') }
  return (
    <Section title="Collect"><Card>
      {todo.map((s) => <Field key={s.id} label={`Barcode: ${s.sampleType}`} hint={j.items.find((i) => i.member.id === (s as { memberId?: string }).memberId)?.member.fullName} value={f.v.codes[s.id] ?? ''} onChangeText={(x) => f.set('codes', { ...f.v.codes, [s.id]: x })} autoCapitalize="characters" maxLength={24} />)}
      {f.errors.samples && todo.some((s) => (f.v.codes[s.id] ?? '').trim().length < 6) && <T v="small" c={C.danger}>{f.errors.samples}</T>}<T v="small" c={C.sub}>Type the code printed on each tube label.</T>
      <Field label="Cold box number" {...f.bind('boxId')} autoCapitalize="characters" maxLength={20} /><Field label="Box temperature in °C" hint={`Safe range: ${COLD_BOX.min} to ${COLD_BOX.max} °C`} {...f.bind('boxTempC')} keyboardType="numbers-and-punctuation" maxLength={5} />
      {Number.isFinite(temp) && !coldBoxOk(temp) && <Note tone="warning" icon="thermometer-alert">The box is outside the safe range. Change the ice packs and read it again. If you cannot, call operations.</Note>}
      {j.cashDue > 0 && <Check label={`I received ${formatMoney(j.cashDue)} in cash`} on={f.v.cashReceived} onPress={() => f.set('cashReceived', !f.v.cashReceived)} />}
      <Field label="4-digit code from the customer" {...f.bind('code')} keyboardType="number-pad" maxLength={4} /><Button label="Finish collection" onPress={save} />
    </Card></Section>
  )
}
export default function JobScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), q = useGet<Job>(`/collector/jobs/${id}`, 20_000)
  useWatch(id)
  const step = (s: string, done: string) => act(() => api.post(`/collector/jobs/${id}/${s}`), done)
  const decline = async () => { const reason = await askText({ title: 'Decline this visit?', body: 'It goes to another collector.', input: 'Reason', action: 'Decline', danger: true }); if (reason && (await act(() => api.post(`/collector/jobs/${id}/decline`, { reason }), 'Visit declined'))) router.dismissTo('/collector' as '/') }
  return (
    <Screen title="Visit" subtitle={q.data?.code}>
      <Q q={q}>{(j) => {
        const dest = j.destLat != null && j.destLng != null ? { lat: j.destLat, lng: j.destLng } : null, a = j.addressSnapshot, fast = Math.max(0, ...j.items.map((i) => (i.test ?? i.package)?.fastingHours ?? 0))
        return (
          <>
            <Card><Pill label={BOOKING_STATUS_LABELS[j.status]} tone={BOOKING_STATUS_TONE[j.status]} /><T v="h2">{j.customer.name}</T><T>{fmtSlot(j.scheduledStart, j.scheduledEnd)}</T>{a && <T v="small" c={C.sub}>{[a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(', ')}</T>}{j.notes && <Note>{j.notes}</Note>}
              {j.assignmentStatus !== 'COMPLETED' && <Row>{j.customer.phone && <Button style={{ flex: 1 }} small kind="soft" icon="phone" label="Call" onPress={() => act(() => openUrl(`tel:+91${j.customer.phone}`))} />}{dest && <Button style={{ flex: 1 }} small kind="soft" icon="directions" label="Directions" onPress={() => act(() => openUrl(`https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}`))} />}</Row>}</Card>
            {dest && j.assignmentStatus !== 'COMPLETED' && <Map label="Map of the visit" center={dest} dest={dest} height={200} zoom={15} />}
            {j.assignmentStatus === 'ASSIGNED' && <Button label="Accept visit" onPress={() => step('accept', 'Visit accepted')} />}
            {j.status === 'COLLECTOR_ASSIGNED' && <><Button icon="moped-outline" kind={j.assignmentStatus === 'ASSIGNED' ? 'soft' : 'primary'} label="Start the trip" onPress={() => step('start', 'Trip started. The customer can see you are on the way.')} /><Button kind="danger" label="Decline" onPress={decline} /></>}
            {j.status === 'COLLECTOR_EN_ROUTE' && <><ShareLocation id={id} /><Button label="I have arrived" onPress={() => step('arrive', 'Marked as arrived')} /></>}
            {j.status === 'COLLECTOR_ARRIVED' && <Collect j={j} />}
            <Section title="Patients and tests"><Card>{j.items.map((i) => <View key={i.id}><T v="h3">{i.name}</T><T v="small" c={C.sub}>{i.member.fullName}, {ageFrom(i.member.dateOfBirth)}, {title(i.member.gender).toLowerCase()}</T></View>)}{fast > 0 && <Note tone="warning" icon="food-off-outline">Ask when they last ate. These tests need {fast} hours of fasting.</Note>}</Card></Section>
            <Section title="Samples"><Card>{j.samples.map((s) => <Row key={s.id} between><View><T v="h3">{s.sampleType}</T>{s.barcode && <T v="small" c={C.sub}>{s.barcode}</T>}</View><Pill label={title(s.status)} tone={s.status === 'PENDING' ? 'neutral' : s.status === 'REJECTED' ? 'danger' : 'success'} /></Row>)}</Card></Section>
            <Card><T v="small" c={C.sub}>Deliver to</T><T v="h3">{j.laboratory.name}</T><T v="small" c={C.sub}>{j.laboratory.address}</T></Card>
            {j.assignmentStatus === 'COMPLETED' && <Button kind="outline" label="Back to visits" onPress={() => router.dismissTo('/collector' as '/')} />}
          </>
        )
      }}</Q>
    </Screen>
  )
}
