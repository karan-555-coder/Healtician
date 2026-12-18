import { useState } from 'react'
import { View } from 'react-native'
import { reminderSchema } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { DAYS, fmtMinute } from '@/lib/format'
import { C } from '@/lib/theme'
import { Button, Card, Chip, Empty, Field, Link, Note, Q, Row, Screen, T, act, useForm, useGet } from '@/ui'

interface Reminder { id: string; title: string; minuteOfDay: number; weekdays: number[]; active: boolean }
const ALL = [0, 1, 2, 3, 4, 5, 6]
export default function Reminders() {
  const q = useGet<Reminder[]>('/reminders'), [open, setOpen] = useState(false)
  const f = useForm({ title: '', time: '08:00', weekdays: ALL, minuteOfDay: 0 })
  const save = async () => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(f.v.time.trim()), at = m && +m[1]! < 24 && +m[2]! < 60 ? +m[1]! * 60 + +m[2]! : undefined
    if (await f.submit(reminderSchema, { title: f.v.title, weekdays: f.v.weekdays, minuteOfDay: at }, (d) => api.post('/reminders', d), 'Reminder added')) { setOpen(false); f.set('title', '') }
  }
  const put = (r: Reminder, x: Partial<Reminder>) => act(() => api.put(`/reminders/${r.id}`, { title: r.title, minuteOfDay: r.minuteOfDay, weekdays: r.weekdays, active: r.active, ...x }))
  return (
    <Screen title="Reminders">
      <Note>Reminders arrive as notifications in the app. Please do not rely on them alone for important medicines.</Note>
      {open ? <Card><Field label="Remind me to" {...f.bind('title')} maxLength={80} placeholder="Drink water, evening walk" /><Field label="Time (24 hour, HH:MM)" {...f.bind('time')} error={f.errors.minuteOfDay && 'Use a time such as 08:00 or 19:30'} maxLength={5} /><Row wrap gap={6}>{ALL.map((d) => <Chip key={d} label={DAYS[d]!} on={f.v.weekdays.includes(d)} onPress={() => f.set('weekdays', f.v.weekdays.includes(d) ? f.v.weekdays.filter((x) => x !== d) : [...f.v.weekdays, d].sort())} />)}</Row>{f.errors.weekdays && <T v="small" c={C.danger}>Choose at least one day</T>}<Button label="Add reminder" onPress={save} /><Button kind="outline" label="Cancel" onPress={() => setOpen(false)} /></Card> : <Button icon="plus" kind="soft" label="New reminder" onPress={() => setOpen(true)} />}
      <Q q={q} empty={<Empty icon="bell-ring-outline" title="No reminders yet" />}>{(l) => l.map((r) => <Card key={r.id} style={!r.active && { opacity: 0.65 }}><Row between top><View style={{ flex: 1 }}><T v="h2">{fmtMinute(r.minuteOfDay)}</T><T v="h3">{r.title}</T><T v="small" c={C.sub}>{r.weekdays.length === 7 ? 'Every day' : r.weekdays.map((d) => DAYS[d]).join(', ')}</T></View><Chip label={r.active ? 'On' : 'Off'} on={r.active} onPress={() => void put(r, { active: !r.active })} /></Row><Link label="Delete" color={C.danger} onPress={() => act(() => api.del(`/reminders/${r.id}`), 'Reminder deleted')} /></Card>)}</Q>
    </Screen>
  )
}
