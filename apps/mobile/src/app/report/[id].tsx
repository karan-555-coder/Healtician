import * as Clipboard from 'expo-clipboard'
import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Platform, Share, View } from 'react-native'
import { BRAND, FLAG_LABELS, rangeText, type ResultFlag, type Tone } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { fmtDate, fmtDay, fmtWhen, plural, title } from '@/lib/format'
import { openUrl } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { Explanation, Report, ReportParam } from '@/lib/types'
import { Button, Card, Chips, DemoNote, Disclaimer, Divider, Link, Note, Pill, Q, Row, Screen, Section, T, act, go, useGet } from '@/ui'
import { useMe, usePeople } from '@/ui/cards'
import { RangeBar } from '@/ui/charts'
import { toast } from '@/ui/dialog'

const FLAG: Record<ResultFlag, [Tone, string]> = { LOW: ['warning', 'arrow-down'], HIGH: ['warning', 'arrow-up'], NORMAL: ['success', 'check'], NONE: ['neutral', 'minus'] }
const Param = ({ p }: { p: ReportParam }) => (
  <View style={{ gap: 5, paddingVertical: 8 }}>
    <Row between top><View style={{ flex: 1 }}><T v="h3">{p.name}</T><T v="small" c={C.sub}>Range: {rangeText(p.refLow, p.refHigh, p.unit)}</T></View><View style={{ alignItems: 'flex-end', gap: 4 }}><T v="h2">{p.value ?? p.textValue ?? '–'} <T v="small" c={C.sub}>{p.unit}</T></T>{p.flag !== 'NONE' && <Pill label={FLAG_LABELS[p.flag]} tone={FLAG[p.flag][0]} icon={FLAG[p.flag][1]} />}</View></Row>
    {p.value != null && <RangeBar value={p.value} low={p.refLow} high={p.refHigh} />}
    {p.previous && <T v="small" c={C.sub}>Last time: {p.previous.value} {p.unit} on {fmtDay(p.previous.date)}</T>}
    {!!p.description && p.flag !== 'NORMAL' && <T v="small" c={C.sub}>{p.description}</T>}
  </View>
)
const Bullets = ({ name, items }: { name: string; items: string[] }) => (items.length ? <View style={{ gap: 5 }}><T v="h3">{name}</T>{items.map((x, i) => <T key={i} v="small">• {x}</T>)}</View> : null)
const Sharing = ({ id }: { id: string }) => {
  const q = useGet<{ id: string; expiresAt: string; views: number; maxViews: number }[]>(`/reports/${id}/shares`)
  const make = async () => {
    const s = await act(() => api.post<{ url: string; expiresAt: string; maxViews: number }>(`/reports/${id}/shares`, { hours: 48 }))
    if (!s) return
    if (Platform.OS === 'web') { await Clipboard.setStringAsync(s.url); toast(`Link copied. It works for 48 hours and opens up to ${s.maxViews} times.`) } else await Share.share({ message: `My lab report. The link works until ${fmtWhen(s.expiresAt)}: ${s.url}` })
  }
  return (
    <Card><T v="h2">Share with a doctor</T><T v="small" c={C.sub}>Anyone with the link can open the PDF. It stops working after 48 hours, and you can turn it off sooner.</T><Button kind="soft" icon="share-variant-outline" label="Create a link" onPress={make} />
      {q.data?.map((s) => <Row key={s.id} between><T v="small" style={{ flex: 1 }}>Until {fmtWhen(s.expiresAt)} · opened {s.views} of {s.maxViews}</T><Link label="Turn off" color={C.danger} onPress={() => act(() => api.del(`/reports/${id}/shares/${s.id}`), 'Link turned off')} /></Row>)}</Card>
  )
}
export default function ReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const me = useMe().data, q = useGet<Report>(`/reports/${id}`), { people } = usePeople('canViewReports')
  const [x, setX] = useState<Explanation | null>(null), [only, setOnly] = useState<'all' | 'out'>('all')
  const explain = async () => { const r = await act(() => api.post<Explanation>(`/reports/${id}/explain`)); if (r) setX(r) }
  return (
    <Screen title="Report" subtitle={q.data?.code}>
      <Q q={q}>{(r) => {
        const out = r.parameters.filter((p) => p.flag === 'LOW' || p.flag === 'HIGH'), shown = only === 'out' ? out : r.parameters
        return (
          <>
            {r.isDemo && <DemoNote />}
            {r.urgent && <Note tone="danger" icon="phone-alert-outline">Our laboratory doctor wants you to speak with a doctor soon about this report. If you feel unwell now, call 112.</Note>}
            <Card><T v="h2">{r.title}</T><T v="small" c={C.sub}>{r.member.fullName}, {plural(r.member.age, 'year')}, {title(r.member.gender).toLowerCase()}{'\n'}Sample taken {fmtDate(r.collectedAt)} · {r.laboratory.name}</T>
              <T>{out.length ? `${plural(out.length, 'value')} of ${r.parameters.length} outside the reference range.` : 'Every value with a range is inside it.'}</T>
              <Button icon="file-pdf-box" label="Open PDF" onPress={() => act(async () => openUrl((await api.get<{ url: string }>(`/reports/${id}/pdf-link`)).url))} />
              {me && (me.emailVerified
                ? <><Button kind="soft" icon="email-outline" label="Email it to me" onPress={() => act(() => api.post(`/reports/${id}/email`), `Sent to ${me.email}`)} /><T v="small" c={C.sub}>Goes to {me.email}. The PDF opens with {r.member.fullName.split(' ')[0]}&apos;s date of birth as DDMMYYYY.</T></>
                : <Link label={me.email ? 'Confirm your email to get reports by email' : 'Add your email to get reports by email'} onPress={() => go('/account')} />)}</Card>
            {x ? (
              <Card><Row between><T v="h2">In plain words</T><Pill label={x.engine === 'ai' ? 'Written by AI' : 'Automatic summary'} icon={x.engine === 'ai' ? 'creation' : 'cog-outline'} /></Row><T>{x.summary}</T>
                {x.findings.map((f) => <View key={f.code} style={{ gap: 3 }}><T v="h3">{r.parameters.find((p) => p.code === f.code)?.name ?? f.code}</T><T v="small">{f.explanation}</T></View>)}
                <Bullets name="What changed" items={x.trends} /><Bullets name="General habits" items={x.habits} /><Bullets name="Questions for your doctor" items={x.questions} /><Divider /><Disclaimer />
                {x.aiConsent === false && <T v="small" c={C.sub}>AI explanations are off for this account. You can change this under Privacy and data.</T>}</Card>
            ) : <Button kind="soft" icon="text-box-search-outline" label="Explain this report" onPress={explain} />}
            {out.length > 0 && <Chips wrap options={[['all', 'All values'], ['out', `Outside range (${out.length})`]] as const} value={only} onChange={setOnly} />}
            {[...new Set(shown.map((p) => p.group))].map((g) => <Section key={g} title={g}><Card style={{ paddingVertical: 8, gap: 2 }}>{shown.filter((p) => p.group === g).map((p, i) => <View key={p.id}>{i > 0 && <Divider />}<Param p={p} /></View>)}</Card></Section>)}
            {r.remarks && <Note>{r.remarks}</Note>}
            {r.freeCall ? (
              <Card><T v="h2">Your free call</T>{r.freeCall.consultationId ? <><T c={C.sub}>You have used the free call for this report.</T><Button kind="soft" label="Open the appointment" onPress={() => go(`/consultation/${r.freeCall!.consultationId}`)} /></>
                : <><T c={C.sub}>One video call with a doctor or dietitian comes with this report. Book it by {fmtDate(r.freeCall.until)}.</T><Button icon="doctor" label="Talk to a doctor" onPress={() => go(`/consult?freeForReportId=${r.id}&memberId=${r.member.id}`)} /><Button kind="soft" icon="food-apple-outline" label="Talk to a dietitian" onPress={() => go(`/consult?kind=DIETITIAN&freeForReportId=${r.id}&memberId=${r.member.id}`)} /></>}</Card>
            ) : <Button icon="doctor" kind="outline" label="Talk to a doctor about this" onPress={() => go('/consult')} />}<Button icon="chart-line" kind="outline" label="See changes over time" onPress={() => go('/trends')} />
            {people.find((m) => m.id === r.member.id)?.isOwner && <Sharing id={id} />}
            <Card><T v="small" c={C.sub}>{r.signedBy ? `Signed by ${r.signedBy}. ` : ''}Anyone can check that this report is genuine, without seeing the results.</T><Link label={`Verify on ${BRAND.name}`} onPress={() => act(() => openUrl(r.verifyUrl))} /></Card><Disclaimer />
          </>
        )
      }}</Q>
    </Screen>
  )
}
