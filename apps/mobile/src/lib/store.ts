import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Session } from './api'

export const useSession = create<{ ready: boolean; session: Session | null }>(() => ({ ready: false, session: null }))

export interface CartItem { kind: 'TEST' | 'PACKAGE'; id: string; slug: string; name: string; memberIds: string[] }
interface Cart {
  items: CartItem[]; coupon: string | null
  add: (i: Omit<CartItem, 'memberIds'>, memberId: string) => void
  remove: (id: string) => void
  toggleMember: (id: string, memberId: string) => void
  setCoupon: (c: string | null) => void
  clear: () => void
}
/** Lab tests only. Scans are booked one at a time because each needs its own centre. */
export const useCart = create<Cart>()(persist((set) => ({
  items: [], coupon: null,
  add: (i, memberId) => set((s) => (s.items.some((x) => x.id === i.id) ? s : { items: [...s.items, { ...i, memberIds: [memberId] }] })),
  remove: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
  toggleMember: (id, m) => set((s) => ({ items: s.items.map((x) => (x.id !== id ? x : { ...x, memberIds: x.memberIds.includes(m) ? (x.memberIds.length > 1 ? x.memberIds.filter((y) => y !== m) : x.memberIds) : [...x.memberIds, m] })) })),
  setCoupon: (coupon) => set({ coupon }),
  clear: () => set({ items: [], coupon: null }),
}), { name: 'cart', storage: createJSONStorage(() => AsyncStorage) }))

/** Whose health data is on screen. Falls back to the account holder. */
export const useWho = create<{ id: string | null; set: (id: string | null) => void }>((set) => ({ id: null, set: (id) => set({ id }) }))
/** Packages ticked for comparison. */
export const useCompare = create<{ ids: string[]; toggle: (id: string) => void; clear: () => void }>((set) => ({
  ids: [], toggle: (id) => set((s) => ({ ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : s.ids.length < 3 ? [...s.ids, id] : s.ids })), clear: () => set({ ids: [] }),
}))
/** Checkout links by payment id, so the waiting screen can reopen one. */
export const checkoutUrls = new Map<string, string>()
