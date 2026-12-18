import { useLocalSearchParams, router } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { formatMoney } from '@glocal-health/shared'
import { qs } from '@/lib/api'
import { fmtWhen, plural, title } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Consultation, Doctor } from '@/lib/types'
import { Card, Chips, DemoNote, Empty, Field, Icon, IconTile, Note, Pill, Q, Row, Screen, Section, T, go, useGet } from '@/ui'

export const consultTone = (s: string) => (s === 'COMPLETED' ? 'success' : s === 'CANCELLED' || s === 'NO_SHOW' ? 'danger' : s === 'PENDING_PAYMENT' ? 'warning' : 'info') as 'success' | 'danger' | 'warning' | 'info'
export const ConsultCard = ({ c }: { c: Consultation }) => (
  <Card onPress={() => go(`/consultation/${c.id}`)} label={`Appointment with ${c.doctor.name}`}>
    <Row between top><View style={{ flex: 1 }}><T v="h3">{c.doctor.name}</T><T v="small" c={C.sub}>{c.doctor.specialization} · for {c.member.fullName}</T></View><Pill label={title(c.status)} tone={consultTone(c.status)} /></Row>
    <Row gap={6}><Icon name="video-outline" size={17} color={C.sub} /><T v="small" c={C.sub}>{fmtWhen(c.startAt)}</T></Row>
  </Card>
)
export default function Consult() {
  const p = useLocalSearchParams<{ kind?: string; freeForReportId?: string; memberId?: string }>(), kind = p.kind === 'DIETITIAN' ? 'DIETITIAN' : 'DOCTOR'
  const [search, setSearch] = useState(''), [spec, setSpec] = useState('')
  const q = useGet<{ items: Doctor[]; specializations: string[] }>(`/catalog/doctors${qs({ kind, specialization: spec, q: search.trim() })}`)
  const mine = useGet<Consultation[]>('/consultations').data?.filter((c) => ['PENDING_PAYMENT', 'SCHEDULED', 'IN_PROGRESS'].includes(c.status)).reverse() ?? []
  const all = useGet<Consultation[]>('/consultations').data?.filter((c) => !['PENDING_PAYMENT', 'SCHEDULED', 'IN_PROGRESS'].includes(c.status)) ?? []
  return (
    <Screen title="Consultations" tab>
      {p.freeForReportId && <Note tone="success" icon="gift-outline">Choose anyone below. This call is free with your report.</Note>}
      {mine.length > 0 && <Section title="Your appointments">{mine.map((c) => <ConsultCard key={c.id} c={c} />)}</Section>}
      <Chips wrap options={[['DOCTOR', 'Doctors'], ['DIETITIAN', 'Dietitians']] as const} value={kind} onChange={(k) => { setSpec(''); router.setParams({ kind: k }) }} />
      <Field label="Find by name or speciality" value={search} onChangeText={setSearch} />
      <Q q={q}>{(d) => (
        <>
          {d.specializations.length > 1 && <Chips options={[['', 'All'], ...d.specializations.map((s) => [s, s] as const)] as (readonly [string, string])[]} value={spec} onChange={setSpec} />}
          {d.items.some((x) => x.isDemo) && <DemoNote text="These are demo profiles, not real practitioners." />}
          {!d.items.length && <Empty icon="account-search-outline" title="No one matches" body="Try another name or speciality." />}
          {d.items.map((x) => (
            <Card key={x.id} onPress={() => go(`/doctor/${x.id}${p.freeForReportId ? `?freeForReportId=${p.freeForReportId}&memberId=${p.memberId}` : ''}`)} label={x.name}>
              <Row gap={14} top><IconTile icon={x.kind === 'DIETITIAN' ? 'food-apple-outline' : 'doctor'} size={54} />
                <View style={{ flex: 1, gap: 2 }}><T v="h3">{x.name}</T><T v="small" c={C.sub}>{x.specialization}{'\n'}{x.qualification}</T><T v="small" c={C.sub}>{plural(x.experienceYears, 'year')} · {x.languages.join(', ')}</T></View>
                <T v="h3">{p.freeForReportId ? 'Free' : formatMoney(x.fee)}</T></Row>
            </Card>
          ))}
        </>
      )}</Q>
      {all.length > 0 && <Section title="Past appointments">{all.slice(0, 10).map((c) => <ConsultCard key={c.id} c={c} />)}</Section>}
    </Screen>
  )
}
