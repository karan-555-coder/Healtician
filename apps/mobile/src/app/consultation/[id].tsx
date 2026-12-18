import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { formatMoney } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { fmtDay, fmtTime, fmtWhen, title } from '@/lib/format'
import { checkout, openUrl } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { Consultation } from '@/lib/types'
import { Button, Card, DemoNote, Disclaimer, Note, Pill, Q, Row, Screen, Section, T, act, go, useGet } from '@/ui'
import { askText } from '@/ui/dialog'
import { PaymentRow } from '@/ui/payment-row'
import { DietPlanView } from '../diet-plans'
import { consultTone } from '../(tabs)/consult'

export default function ConsultationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useGet<Consultation>(`/consultations/${id}`, 30_000)
  const pay = async () => { const p = await act(() => api.post(`/consultations/${id}/pay`)); if (p) await checkout(p) }
  const cancel = async () => {
    const reason = await askText({ title: 'Cancel this appointment?', body: 'Any payment is refunded in full.', input: 'Reason', action: 'Cancel appointment', danger: true })
    if (reason) await act(() => api.post(`/consultations/${id}/cancel`, { reason }), 'Appointment cancelled')
  }
  const join = () => act(async () => openUrl((await api.post<{ url: string }>(`/consultations/${id}/join`)).url))
  return (
    <Screen title="Appointment" subtitle={q.data?.code}>
      <Q q={q}>{(c) => (
        <>
          <Card>
            <Row between top><View style={{ flex: 1 }}><T v="h2">{c.doctor.name}</T><T v="small" c={C.sub}>{c.doctor.specialization} · {c.doctor.qualification}</T></View><Pill label={title(c.status)} tone={consultTone(c.status)} /></Row>
            <T>{fmtWhen(c.startAt)} – {fmtTime(c.endAt)}</T><T v="small" c={C.sub}>For {c.member.fullName}. {c.reason}</T>
            {c.doctor.isDemo && <DemoNote text="Demo profile. Not a real practitioner." />}
          </Card>
          {c.status === 'PENDING_PAYMENT' && <><Note tone="warning" icon="clock-outline">Pay by {c.holdExpiresAt ? fmtTime(c.holdExpiresAt) : 'soon'} to keep this time.</Note><Button label={`Pay ${formatMoney(c.fee)}`} onPress={pay} /></>}
          {['SCHEDULED', 'IN_PROGRESS'].includes(c.status) && <>{!c.videoAvailable && <Note tone="warning" icon="video-off-outline">Video calls are not set up on this server yet, so joining will show an error.</Note>}<Button icon="video-outline" label="Join video call" onPress={join} /><T v="small" c={C.sub} center>Opens 10 minutes before the start time.</T></>}
          {c.cancelReason && <Note tone="danger">{c.cancelReason}</Note>}
          {c.doctorNotes && <Section title="Notes from your appointment"><Card><T selectable>{c.doctorNotes}</T>{c.followUpOn && <T v="small" c={C.sub}>Suggested follow-up: {fmtDay(c.followUpOn)}</T>}</Card></Section>}
          {c.dietPlan && <Section title="Diet plan"><DietPlanView p={c.dietPlan} /></Section>}
          {c.status === 'COMPLETED' && <Button kind="soft" label="Book a follow-up" onPress={() => go(`/doctor/${c.doctor.id}?followUpOfId=${c.id}`)} />}
          {c.payments?.[0] && <Section title="Payment"><PaymentRow p={c.payments[0]} /></Section>}
          {['PENDING_PAYMENT', 'SCHEDULED'].includes(c.status) && <Button kind="danger" label="Cancel appointment" onPress={cancel} />}
          <Disclaimer />
        </>
      )}</Q>
    </Screen>
  )
}
