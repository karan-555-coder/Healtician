import { useEffect } from 'react'
import { io, type Socket } from 'socket.io-client'
import { toast } from '@/ui/dialog'
import { API_ORIGIN, freshToken } from './api'
import { queryClient } from './query'
import type { Tracking } from './types'

let socket: Socket | null = null
const watched = new Map<string, number>()
/** One connection per signed-in session. Screens also poll slowly, so a dropped socket only costs speed. */
export const connect = () => {
  if (socket) return
  const s = (socket = io(API_ORIGIN, { auth: (cb) => { freshToken().then((token) => cb({ token }), () => cb({ token: '' })) } }))
  s.on('connect', () => watched.forEach((_, id) => s.emit('booking:watch', id)))
  s.on('connect_error', () => { if (!s.active) setTimeout(() => socket === s && s.connect(), 5000) })
  s.on('notification', (n: { title: string; body: string }) => { toast(`${n.title}. ${n.body}`, 'info'); void queryClient.invalidateQueries() })
  s.on('booking:status', () => void queryClient.invalidateQueries())
  s.on('tracking', (m: { bookingId: string; location: Tracking['location']; eta: Tracking['eta'] }) =>
    queryClient.setQueryData<Tracking>([`/bookings/${m.bookingId}/tracking`], (d) => d && { ...d, location: m.location, eta: m.eta ?? d.eta }))
}
export const disconnect = () => { socket?.disconnect(); socket = null }
export const useWatch = (id: string) => useEffect(() => {
  watched.set(id, (watched.get(id) ?? 0) + 1)
  if (socket?.connected) socket.emit('booking:watch', id)
  return () => {
    const n = watched.get(id)! - 1
    if (n) watched.set(id, n)
    else { watched.delete(id); socket?.emit('booking:unwatch', id) }
  }
}, [id])
