import { IST_OFFSET_MS, istDateKey } from '@glocal-health/shared'

/** Everything is shown in Indian time. Done by hand because Hermes lacks full Intl on some devices. */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
type D = string | Date
const ist = (d: D) => new Date(new Date(d).getTime() + IST_OFFSET_MS)
export const fmtDate = (d: D, year = true) => { const x = ist(d); return `${x.getUTCDate()} ${MON[x.getUTCMonth()]}${year ? ` ${x.getUTCFullYear()}` : ''}` }
/** For date-only columns (birthdays, plan dates), which are stored at UTC midnight. */
export const fmtDay = (d: D) => { const x = new Date(d); return `${x.getUTCDate()} ${MON[x.getUTCMonth()]} ${x.getUTCFullYear()}` }
export const fmtMinute = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`
export const fmtTime = (d: D) => { const x = ist(d); return fmtMinute(x.getUTCHours() * 60 + x.getUTCMinutes()) }
export const relDay = (d: D) => {
  const k = istDateKey(new Date(d)), at = (n: number) => istDateKey(new Date(Date.now() + n * 86400_000))
  return k === at(0) ? 'Today' : k === at(1) ? 'Tomorrow' : k === at(-1) ? 'Yesterday' : `${DAYS[ist(d).getUTCDay()]}, ${fmtDate(d, false)}`
}
export const fmtWhen = (d: D) => `${relDay(d)}, ${fmtTime(d)}`
export const fmtSlot = (a: D, b: D) => `${relDay(a)}, ${fmtTime(a)} – ${fmtTime(b)}`
export const ago = (d: D) => {
  const m = Math.floor((Date.now() - new Date(d).getTime()) / 60000)
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 10080 ? `${Math.floor(m / 1440)} d ago` : fmtDate(d)
}
export const nextDays = (n: number) => Array.from({ length: n }, (_, i) => {
  const key = istDateKey(new Date(Date.now() + i * 86400_000)), x = new Date(key)
  return { key, dow: i === 0 ? 'Today' : DAYS[x.getUTCDay()]!, day: x.getUTCDate(), mon: MON[x.getUTCMonth()]! }
})
export const title = (s: string) => { const t = s.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1) }
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const num = (n: number) => String(Math.round(n)).replace(/(\d)(?=(\d\d)+\d$)/g, '$1,')
