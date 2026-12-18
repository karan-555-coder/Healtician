import { router } from 'expo-router'
import { useRef } from 'react'
import { createBookingSchema } from '@glocal-health/shared'
import { ApiError, api, errorText } from './api'
import { checkout } from './pay'
import { queryClient } from './query'
import { toast } from '@/ui/dialog'

const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 60)
/** Places an order once. Retrying the same order reuses its key, so a lost reply cannot book twice. */
export const usePlaceOrder = (onPlaced?: () => void) => {
  const last = useRef<{ body: string; key: string } | null>(null)
  return async (order: Record<string, unknown>) => {
    const body = JSON.stringify(order)
    if (last.current?.body !== body) last.current = { body, key: newKey() }
    const r = createBookingSchema.safeParse({ ...order, idempotencyKey: last.current.key })
    if (!r.success) return toast(r.error.issues[0]!.message, 'danger')
    try {
      const b = await api.post<{ id: string; status: string }>('/bookings', r.data)
      last.current = null
      onPlaced?.()
      void queryClient.invalidateQueries()
      // If checkout cannot start, the booking page still offers Pay and Pay in cash.
      const pay = b.status === 'PENDING_PAYMENT' ? await api.post(`/bookings/${b.id}/pay`).catch((e) => { toast(errorText(e), 'danger'); return null }) : null
      if (pay) await checkout(pay, true)
      else { router.replace(`/booking/${b.id}`); if (b.status !== 'PENDING_PAYMENT') toast('Your booking is confirmed') }
    } catch (e) {
      toast(errorText(e), 'danger')
      if (e instanceof ApiError && e.status === 409) void queryClient.invalidateQueries() // Price or slot changed: show the new one.
    }
  }
}
