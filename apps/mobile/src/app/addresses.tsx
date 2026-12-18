import * as Location from 'expo-location'
import { useState } from 'react'
import { View } from 'react-native'
import { addressSchema } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { C } from '@/lib/theme'
import type { Address } from '@/lib/types'
import { Button, Card, Check, Chips, Empty, Field, Link, Pill, Q, Row, Screen, T, act, useForm, useGet } from '@/ui'
import { confirm, toast } from '@/ui/dialog'
import { Map } from '@/ui/map'

const Edit = ({ a, done }: { a?: Address; done: () => void }) => {
  const f = useForm({ label: a?.label ?? 'Home', line1: a?.line1 ?? '', line2: a?.line2 ?? '', landmark: a?.landmark ?? '', city: a?.city ?? '', state: a?.state ?? '', pincode: a?.pincode ?? '', isDefault: a?.isDefault ?? false, lat: a?.lat ?? null as number | null, lng: a?.lng ?? null as number | null })
  const cities = useGet<{ city: string; lat: number; lng: number }[]>('/catalog/cities').data
  const pin = f.v.lat != null && f.v.lng != null ? { lat: f.v.lat, lng: f.v.lng } : null
  const put = (p: { lat: number; lng: number }) => f.setV((v) => ({ ...v, ...p }))
  const here = () => act(async () => {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error('Location is off for this app. You can tap the map instead.')
    const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => { throw new Error('We could not find your location. Tap the map instead.') })
    put({ lat: coords.latitude, lng: coords.longitude })
  })
  const save = async () => {
    if (!pin) return toast('Mark your door on the map so the collector can find it', 'danger')
    const r = await f.submit(addressSchema, { ...f.v, line2: f.v.line2 || null, landmark: f.v.landmark || null }, (d) => (a ? api.put<{ serviceable: boolean }>(`/addresses/${a.id}`, d) : api.post<{ serviceable: boolean }>('/addresses', d)))
    if (r) { toast(r.serviceable ? 'Address saved' : 'Saved, but we do not collect samples in this pincode yet', r.serviceable ? 'success' : 'warning'); done() }
  }
  return (
    <Card><T v="h2">{a ? 'Edit address' : 'New address'}</T><Chips wrap options={[['Home', 'Home'], ['Work', 'Work'], ['Parents', 'Parents'], ['Other', 'Other']] as const} value={f.v.label as 'Home'} onChange={(x) => f.set('label', x)} />
      <Field label="Flat, building, street" {...f.bind('line1')} autoComplete="street-address" /><Field label="Area (optional)" {...f.bind('line2')} /><Field label="Landmark (optional)" {...f.bind('landmark')} />
      <Row top><View style={{ flex: 1 }}><Field label="Pincode" {...f.bind('pincode')} keyboardType="number-pad" maxLength={6} autoComplete="postal-code" /></View><View style={{ flex: 1 }}><Field label="City" {...f.bind('city')} /></View></Row><Field label="State" {...f.bind('state')} />
      <T v="h3">Mark your door</T><T v="small" c={C.sub}>{pin ? 'Tap the map to move the pin.' : 'Tap the map, or use your location.'}</T><Button small kind="soft" icon="crosshairs-gps" label="Use my location" onPress={here} />
      {cities && <Map label="Map for choosing your address" center={pin ?? cities.find((c) => c.city.toLowerCase() === f.v.city.trim().toLowerCase()) ?? cities.find((c) => c.city === 'Gurugram') ?? cities[0]!} pin={pin} onPick={put} zoom={pin ? 15 : 12} />}
      <Check label="Use this address first" on={f.v.isDefault} onPress={() => f.set('isDefault', !f.v.isDefault)} /><Button label="Save address" onPress={save} /><Button kind="outline" label="Cancel" onPress={done} /></Card>
  )
}
export default function Addresses() {
  const q = useGet<Address[]>('/addresses'), [edit, setEdit] = useState<string | null>(null)
  return (
    <Screen title="Addresses">
      {edit === 'new' ? <Edit done={() => setEdit(null)} /> : <Button kind="soft" icon="map-marker-plus-outline" label="Add an address" onPress={() => setEdit('new')} />}
      <Q q={q} empty={edit ? <View /> : <Empty icon="map-marker-outline" title="No addresses yet" />}>{(l) => l.map((a) => edit === a.id ? <Edit key={a.id} a={a} done={() => setEdit(null)} /> : (
        <Card key={a.id}><Row between><T v="h3">{a.label}</T>{a.isDefault && <Pill tone="success" label="Used first" />}</Row><T v="small" c={C.sub}>{[a.line1, a.line2, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(', ')}</T><Row gap={20}><Link label="Edit" onPress={() => setEdit(a.id)} /><Link label="Delete" color={C.danger} onPress={async () => { if (await confirm({ title: 'Delete this address?', action: 'Delete', danger: true })) await act(() => api.del(`/addresses/${a.id}`), 'Address deleted') }} /></Row></Card>
      ))}</Q>
    </Screen>
  )
}
