import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { BRAND, type RoleKey } from '@glocal-health/shared'

const host = Platform.OS === 'web' ? (typeof location === 'undefined' ? 'localhost' : location.hostname) : (Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost')
export const API_ORIGIN = (process.env.EXPO_PUBLIC_API_URL ?? `http://${host}:4000`).replace(/\/$/, '')
const BASE = `${API_ORIGIN}/api/v1`

export interface Session { accessToken: string; refreshToken: string; role: RoleKey; needsProfile: boolean }
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details: { path: string; message: string }[] = []) { super(message) }
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

// ───────────── Session storage ─────────────

const KEY = `${BRAND.scheme}.session`
const store = Platform.OS === 'web'
  ? { get: async () => localStorage.getItem(KEY), set: async (v: string) => localStorage.setItem(KEY, v), del: async () => localStorage.removeItem(KEY) }
  : { get: () => SecureStore.getItemAsync(KEY), set: (v: string) => SecureStore.setItemAsync(KEY, v), del: () => SecureStore.deleteItemAsync(KEY) }

let current: Session | null = null
let onChange: (s: Session | null) => void = () => {}
export const onSession = (fn: typeof onChange) => { onChange = fn }
export const accessToken = () => current?.accessToken ?? ''
const read = async (): Promise<Session | null> => { try { return JSON.parse((await store.get()) ?? 'null') } catch { return null } }
export const loadSession = async () => { current = await read(); onChange(current) }
export const saveSession = async (s: Session | null) => {
  current = s
  if (s) await store.set(JSON.stringify(s))
  else await store.del()
  onChange(s)
}

// ───────────── Requests ─────────────

const send = async (method: string, path: string, body?: unknown, token?: string) => {
  const form = typeof FormData !== 'undefined' && body instanceof FormData
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
    })
  } catch { throw new ApiError(0, 'OFFLINE', 'We cannot reach the server. Check your connection and try again.') }
  const text = await res.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { /* handled below */ }
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'Something went wrong. Please try again.', data?.error?.details ?? [])
  return data
}

let refreshing: Promise<boolean> | null = null
/** One refresh at a time, across browser tabs too: a replayed refresh token ends the session. */
const refresh = (stale: string) => (refreshing ??= (async () => {
  const run = async () => {
    const saved = await read()
    if (!saved) { await saveSession(null); return false }
    if (saved.accessToken !== stale) { current = saved; return true }
    try {
      await saveSession(await send('POST', '/auth/refresh', { refreshToken: saved.refreshToken }))
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { await saveSession(null); return false }
      throw e
    }
  }
  const locks = Platform.OS === 'web' ? (navigator as any).locks : undefined
  return locks ? locks.request(`${KEY}.refresh`, run) : run()
})().finally(() => { refreshing = null }))

export const request = async <T = any>(method: string, path: string, body?: unknown): Promise<T> => {
  const token = current?.accessToken
  try { return await send(method, path, body, token) } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401 || !token || path.startsWith('/auth/')) throw e
    if (!(await refresh(token))) throw e
    return send(method, path, body, current?.accessToken)
  }
}
export const api = {
  get: <T = any>(p: string) => request<T>('GET', p),
  post: <T = any>(p: string, b: unknown = {}) => request<T>('POST', p, b),
  put: <T = any>(p: string, b: unknown = {}) => request<T>('PUT', p, b),
  patch: <T = any>(p: string, b: unknown = {}) => request<T>('PATCH', p, b),
  del: <T = any>(p: string) => request<T>('DELETE', p),
}
export const qs = (o: Record<string, string | number | boolean | null | undefined>) => {
  const s = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
  return s ? `?${s}` : ''
}
/** Socket handshakes cannot retry on 401 by themselves, so they ask for a checked token first. */
export const freshToken = async () => { await request('GET', '/notifications?limit=1'); return accessToken() }
