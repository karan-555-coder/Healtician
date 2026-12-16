import type { Payment } from '@/lib/types'
import { Empty, Q, Screen, useGet } from '@/ui'
import { PaymentRow } from '@/ui/payment-row'

type P = Payment & { booking: { code: string } | null; consultation: { code: string } | null; subscription: { plan: { name: string } } | null }
export default function Payments() {
  const q = useGet<P[]>('/payments')
  return <Screen title="Payments and refunds"><Q q={q} empty={<Empty icon="credit-card-outline" title="No payments yet" />}>{(l) => l.map((p) => <PaymentRow key={p.id} p={p} what={p.booking ? `Booking ${p.booking.code}` : p.consultation ? `Appointment ${p.consultation.code}` : p.subscription?.plan.name} />)}</Q></Screen>
}
