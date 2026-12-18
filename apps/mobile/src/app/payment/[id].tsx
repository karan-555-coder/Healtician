import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { formatMoney } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { openUrl } from '@/lib/pay'
import { queryClient } from '@/lib/query'
import { checkoutUrls } from '@/lib/store'
import { C } from '@/lib/theme'
import { Button, DemoNote, IconTile, Q, Screen, T, act } from '@/ui'

interface Status { id: string; status: string; failureReason: string | null; bookingId: string | null; consultationId: string | null; subscriptionId: string | null; provider: string; amount: number }
// A refund means the money came back, for example because the time was already released. It is never shown as confirmed.
const isFinal = (s?: string) => s === 'PAID' || s === 'REFUNDED' || s === 'PARTIALLY_REFUNDED'
const SAY: Record<string, [string, string, string, string]> = {
  PAID: ['check-circle-outline', C.success, 'Payment received', 'Thank you. Everything is confirmed.'],
  REFUNDED: ['cash-refund', C.warning, 'Your payment was returned', 'The booking was already closed when the payment arrived, or it was cancelled. Nothing is booked. Please choose a time again.'],
  PARTIALLY_REFUNDED: ['cash-refund', C.warning, 'Part of your payment was returned', 'Open the details to see what changed.'],
  FAILED: ['close-circle-outline', C.danger, 'Payment did not go through', ''],
}
/** Waits for the server to confirm. The checkout page closing is never taken as proof of payment. */
export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: [`/payments/${id}`], queryFn: () => api.get<Status>(`/payments/${id}`), refetchInterval: (x) => (isFinal(x.state.data?.status) ? false : 2500), staleTime: 0 })
  const s = q.data?.status, url = checkoutUrls.get(id)
  useEffect(() => { if (isFinal(s)) void queryClient.invalidateQueries({ predicate: (x) => x.queryKey[0] !== `/payments/${id}` }) }, [s, id])
  const to = q.data?.bookingId ? `/booking/${q.data.bookingId}` : q.data?.consultationId ? `/consultation/${q.data.consultationId}` : '/plans'
  return (
    <Screen title="Payment">
      <Q q={q} rows={1}>{(d) => (
        <View style={{ alignItems: 'center', gap: 14, paddingVertical: 30 }}>
          {SAY[d.status] ? <IconTile icon={SAY[d.status]![0]} color={SAY[d.status]![1]} size={84} /> : <ActivityIndicator size="large" color={C.brand} />}
          <T v="h1" center>{SAY[d.status]?.[2] ?? 'Waiting for payment'}</T>
          <T v="h2">{formatMoney(d.amount)}</T>
          <T c={C.sub} center>{d.status === 'FAILED' ? `${d.failureReason ?? 'No money was taken.'} You can try again.` : SAY[d.status]?.[3] ?? 'Finish in the checkout window. This page updates by itself.'}</T>
          {d.provider === 'SANDBOX' && <DemoNote text="Test payment. No payment gateway is connected and no money moves." />}
        </View>
      )}</Q>
      {s && !isFinal(s) && url && <Button label={s === 'FAILED' ? 'Try again' : 'Open checkout again'} onPress={() => act(() => openUrl(url))} />}
      {s && <Button kind={isFinal(s) ? 'primary' : 'outline'} label={s === 'PAID' ? 'Continue' : isFinal(s) ? 'See details' : 'Go back to details'} onPress={() => router.replace(to as '/')} />}
    </Screen>
  )
}
