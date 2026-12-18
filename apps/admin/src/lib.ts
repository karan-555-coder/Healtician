import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IST_OFFSET_MS, istDateKey, type PermissionKey, type RoleKey } from '@glocal-health/shared'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { io, type Socket } from 'socket.io-client'

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:4000'

// ───────────── Session ─────────────

export interface Me { id: string; email: string | null; role: RoleKey; permissions: PermissionKey[]; profile: { fullName: string } | null }
interface State { status: 'loading' | 'out' | 'in'; me: Me | null }

/**
 * The access token lives only in memory. The refresh token is kept in
 * sessionStorage, so it is gone when the tab closes.
 */
const KEY = 'console.refresh'
let access = ''
let state: State = { status: 'loading', me: null }
const subs = new Set<() => void>()
const setState = (s: State) => { state = s; subs.forEach((f) => f()) }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useSession = () => useSyncExternalStore(subscribe, () => state)
export const useCan = () => {
  const { me } = useSession()
  return (...p: PermissionKey[]) => p.some((x) => me?.permissions.includes(x))
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { path: string; message: string }[]) { super(message) }
}
const call = async (method: string, path: string, body?: unknown) => {
  let res: Response
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, { method, headers: { ...(access && { authorization: `Bearer ${access}` }), ...(body !== undefined && { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'OFFLINE', 'Cannot reach the server. Check your connection.')
  }
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? 'Something went wrong', json?.error?.details)
  return json
}

let refreshing: Promise<boolean> | null = null
/** One refresh at a time: the server treats a replayed refresh token as stolen. */
const refresh = () => (refreshing ??= (async () => {
  const refreshToken = sessionStorage.getItem(KEY)
  if (!refreshToken) return false
  try {
    const s = await call('POST', '/auth/refresh', { refreshToken })
    access = s.accessToken
    sessionStorage.setItem(KEY, s.refreshToken)
    return true
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) sessionStorage.removeItem(KEY)
    return false
  }
})().finally(() => { refreshing = null }))

export const request = async <T = any>(method: string, path: string, body?: unknown): Promise<T> => {
  try {
    return await call(method, path, body)
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e
    if (await refresh()) return call(method, path, body)
    endSession()
    throw e
  }
}
let socket: Socket | null = null
const endSession = () => {
  access = ''
  sessionStorage.removeItem(KEY)
  socket?.disconnect()
  socket = null
  setState({ status: 'out', me: null })
}
const enter = async () => setState({ status: 'in', me: await call('GET', '/me') })

export const boot = async () => {
  if (!(await refresh())) return setState({ status: 'out', me: null })
  await enter().catch(endSession)
}
export const signIn = async (email: string, password: string) => {
  const s = await call('POST', '/auth/staff/login', { email, password })
  if (s.role === 'COLLECTOR') throw new ApiError(403, 'WRONG_APP', 'Collectors work in the mobile app. Sign in there with your phone number.')
  access = s.accessToken
  sessionStorage.setItem(KEY, s.refreshToken)
  await enter()
}
export const signOut = async () => {
  await call('POST', '/auth/logout', {}).catch(() => {})
  endSession()
}

// ───────────── Data hooks ─────────────

export const splitList = (s: string) => s.split(/[,\s]+/).filter(Boolean)
export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]))
  return p.size ? `?${p}` : ''
}
export const useGet = <T = any>(path: string | null, opts: { every?: number; keep?: boolean } = {}) =>
  useQuery<T, ApiError>({ queryKey: [path], queryFn: () => request<T>('GET', path!), enabled: !!path, refetchInterval: opts.every, ...(opts.keep && { placeholderData: ((old: unknown) => old) as never }) })

/** Runs a change, then refreshes what is on screen. */
export const useAct = <V = void, T = any>(fn: (v: V) => Promise<T>, opts: { done?: string; then?: (r: T) => void; fail?: (e: ApiError) => void } = {}) => {
  const qc = useQueryClient()
  return useMutation<T, ApiError, V>({
    mutationFn: fn,
    onSuccess: (r) => {
      void qc.invalidateQueries()
      if (opts.done) toast(opts.done)
      opts.then?.(r)
    },
    onError: (e) => (opts.fail ?? ((x) => toast(x.message, 'bad')))(e),
  })
}

// ───────────── Toasts ─────────────

export interface Toast { id: number; text: string; tone: 'good' | 'bad' }
let toasts: Toast[] = [], n = 0
const toastSubs = new Set<() => void>()
const put = (t: Toast[]) => { toasts = t; toastSubs.forEach((f) => f()) }
export const toast = (text: string, tone: Toast['tone'] = 'good') => {
  const id = ++n
  put([...toasts.slice(-2), { id, text, tone }])
  setTimeout(() => put(toasts.filter((t) => t.id !== id)), tone === 'bad' ? 7000 : 3500)
}
const subscribeToasts = (f: () => void) => { toastSubs.add(f); return () => { toastSubs.delete(f) } }
export const useToasts = () => useSyncExternalStore(subscribeToasts, () => toasts)

// ───────────── Live events ─────────────

export type LiveEvent = 'tracking' | 'booking:status' | 'booking:new' | 'booking:unassigned' | 'ticket'
export const useLive = (fn: (event: LiveEvent, data: any) => void) => {
  const { status } = useSession()
  const latest = useRef(fn)
  useEffect(() => { latest.current = fn })
  useEffect(() => {
    if (status !== 'in') return
    // The token is read again on each reconnect, after it has been refreshed.
    const s = (socket ??= io(API_URL, { auth: (cb) => cb({ token: access }) }))
    const any = (e: string, d: unknown) => latest.current(e as LiveEvent, d)
    const onFail = (e: Error) => { if (e.message === 'UNAUTHENTICATED') void refresh().then((ok) => { if (ok) s.connect() }) }
    s.onAny(any)
    s.on('connect_error', onFail)
    return () => { s.offAny(any); s.off('connect_error', onFail) }
  }, [status])
}

// ───────────── Formatting ─────────────

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o })
const D = fmt({ day: 'numeric', month: 'short', year: 'numeric' }), T = fmt({ hour: 'numeric', minute: '2-digit' }), DT = fmt({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const day = (v?: string | null) => (v ? D.format(new Date(v)) : 'None')
export const time = (v?: string | null) => (v ? T.format(new Date(v)) : '')
export const when = (v?: string | null) => (v ? DT.format(new Date(v)) : 'None')
export const today = () => istDateKey()
/** datetime-local fields are shown and read in Indian time, whatever the computer is set to. */
export const toLocal = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() + IST_OFFSET_MS).toISOString().slice(0, 16) : '')
export const fromLocal = (v: string) => new Date(new Date(`${v}:00.000Z`).getTime() - IST_OFFSET_MS).toISOString()
export const openLink = async (path: string) => {
  // Opened before the request, or the browser blocks the new tab.
  const w = window.open('', '_blank')
  try {
    const { url } = await request('GET', path)
    if (w) { w.opener = null; w.location.href = url } else location.href = url
  } catch (e) {
    w?.close()
    toast((e as Error).message, 'bad')
  }
}
