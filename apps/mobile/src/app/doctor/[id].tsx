import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { consultationSchema, formatMoney, istDateKey } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { fmtTime, fmtWhen, plural } from '@/lib/format'
import { checkout } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { Consultation, Doctor } from '@/lib/types'
import { Button, Card, Check, Chip, DemoNote, Empty, Field, Hero, IconTile, Note, Q, Row, Screen, Section, T, useForm, useGet } from '@/ui'
import { DayStrip, PeopleBar, usePeople } from '@/ui/cards'

export default function DoctorScreen() {
  const { id, followUpOfId, freeForReportId, memberId } = useLocalSearchParams<{ id: string; followUpOfId?: string; freeForReportId?: string; memberId?: string }>()
  const q = useGet<Doctor>(`/catalog/doctors/${id}`)
  const all = usePeople('canBook')
  // A free call belongs to the person on the report.
  const p = freeForReportId ? { ...all, people: all.people.filter((m) => m.id === memberId), who: all.people.find((m) => m.id === memberId) } : all
  const [day, setDay] = useState(istDateKey())
  const slots = useGet<{ startAt: string; available: boolean }[]>(`/consultations/slots?doctorId=${id}&date=${day}`)
  const f = useForm({ startAt: '', reason: '', shareReports: false })
  const canShare = !!p.who?.access.canViewReports
  const book = async () => {
    const c = await f.submit(consultationSchema, { ...f.v, shareReports: f.v.shareReports && canShare, doctorId: id, memberId: p.who?.id, followUpOfId: followUpOfId || undefined, freeForReportId: freeForReportId || undefined }, async (d) => {
      const made = await api.post<Consultation>('/consultations', d)
      return { id: made.id, pay: made.status === 'SCHEDULED' ? null : await api.post(`/consultations/${made.id}/pay`).catch(() => null) }
    })
    if (c?.pay) await checkout(c.pay, true)
    else if (c) router.replace(`/consultation/${c.id}`)
  }
  return (
    <Screen title={followUpOfId ? 'Book a follow-up' : 'Book an appointment'} footer={q.data && <Button label={f.v.startAt ? freeForReportId ? `Book the free call for ${fmtWhen(f.v.startAt)}` : `Pay ${formatMoney(q.data.fee)} for ${fmtWhen(f.v.startAt)}` : 'Choose a time'} disabled={!f.v.startAt} onPress={book} />}>
      <Q q={q}>{(d) => (
        <>
          <Hero><Row gap={14} top><IconTile icon={d.kind === 'DIETITIAN' ? 'food-apple-outline' : 'doctor'} color={C.white} size={58} /><View style={{ flex: 1, gap: 3 }}><T v="h2" c={C.white}>{d.name}</T><T v="small" c={C.white}>{d.specialization} · {d.qualification}</T><T v="small" c={C.white}>{plural(d.experienceYears, 'year')} of experience · Reg. {d.registrationNo}</T></View></Row></Hero>
          {d.isDemo && <DemoNote text="Demo profile. Not a real practitioner." />}
          <T c={C.sub}>{d.bio} Speaks {d.languages.join(', ')}.</T>
          <Section title="Who is it for?"><PeopleBar {...p} />{p.people.length === 1 && <T>{p.who?.fullName}</T>}</Section>
          <Section title="When?">
            <DayStrip day={day} onDay={(k) => { f.set('startAt', ''); setDay(k) }} />
            <Q q={slots} rows={1}>{(list) => list.some((s) => s.available)
              ? <Row wrap gap={8}>{list.filter((s) => s.available).map((s) => <Chip key={s.startAt} label={fmtTime(s.startAt)} on={s.startAt === f.v.startAt} onPress={() => f.set('startAt', s.startAt)} />)}</Row>
              : <Empty icon="calendar-remove" title="No times on this day" body="Please try another day." />}</Q>
          </Section>
          <Card>
            <Field label="What would you like to talk about?" {...f.bind('reason')} multiline maxLength={400} />
            {canShare && <Check label="Share recent reports" body={`Lets ${d.name} see the last five reports for this appointment only.`} on={f.v.shareReports} onPress={() => f.set('shareReports', !f.v.shareReports)} />}
          </Card>
          <Note>This is a video appointment. You can cancel up to 2 hours before{freeForReportId ? ' and choose another time' : ' for a full refund'}. For an emergency call 112.</Note>
        </>
      )}</Q>
    </Screen>
  )
}
