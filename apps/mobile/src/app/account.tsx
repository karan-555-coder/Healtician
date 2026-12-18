import { useState } from 'react'
import { istDateKey, profileSchema, requestOtpSchema, verifyOtpSchema } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { enablePush } from '@/lib/push'
import { C } from '@/lib/theme'
import type { Me } from '@/lib/types'
import { Button, Card, Check, Chips, Field, Note, Pill, Q, Row, Screen, T, act, useForm } from '@/ui'
import { useMe } from '@/ui/cards'
import { DateField } from '@/ui/date-field'
import { OtpEntry, type Otp } from '@/ui/otp'
import { GENDERS } from './register'

const Details = ({ me }: { me: Me }) => {
  const p = me.profile!, f = useForm({ fullName: p.fullName, email: me.email ?? '', gender: p.gender, dateOfBirth: p.dateOfBirth?.slice(0, 10) ?? '', city: p.city ?? '' })
  return <Card><Field label="Full name" {...f.bind('fullName')} /><T v="small">Sex</T><Chips wrap options={GENDERS} value={f.v.gender} onChange={(x) => f.set('gender', x)} /><DateField label="Date of birth" value={f.v.dateOfBirth} onChange={(x) => f.set('dateOfBirth', x)} max={istDateKey()} error={f.errors.dateOfBirth} /><Field label="Email" {...f.bind('email')} keyboardType="email-address" autoCapitalize="none" /><Field label="City" {...f.bind('city')} />
    <Button label="Save" onPress={() => f.submit(profileSchema, { ...f.v, email: f.v.email.trim() || null, city: f.v.city.trim() || null, gender: f.v.gender ?? undefined }, (d) => api.patch('/me', d), 'Saved')} /></Card>
}
/** Changing how someone signs in needs proof of the number already on the account, so a borrowed phone or a stolen session is not enough. */
type Both = Otp & { currentDemoCode?: string }
const codes = { code: verifyOtpSchema.shape.code, currentCode: verifyOtpSchema.shape.code }
const confirmPhoneSchema = verifyOtpSchema.extend(codes), confirmEmailSchema = verifyOtpSchema.pick({ code: true }).extend(codes)
const TwoCodes = ({ otp, me, to, f, resend, label, onConfirm, onCancel }: { otp: Both; me: Me; to: string; f: { v: { code: string; currentCode: string }; set: (k: 'code' | 'currentCode', x: string) => void; errors: Record<string, string> }; resend: () => Promise<unknown>; label: string; onConfirm: () => Promise<unknown>; onCancel: () => void }) => (
  <>
    <T v="h3">1. Code for {to}</T><OtpEntry otp={otp} to={to} value={f.v.code} onChange={(x) => f.set('code', x)} resend={resend} />
    <T v="h3">2. Code for your current number</T>
    <T c={C.sub}>{otp.currentDemoCode ? `Enter the code for +91 ${me.phone}.` : `We also sent a code to +91 ${me.phone}, to make sure it is you.`}</T>
    {otp.currentDemoCode && <Note tone="warning" icon="flask-outline">Demo mode: no message is sent. This code is {otp.currentDemoCode}.</Note>}
    <Field label="Code from your current number" value={f.v.currentCode} onChangeText={(x) => f.set('currentCode', x.replace(/\D/g, ''))} error={f.errors.currentCode} keyboardType="number-pad" maxLength={6} style={{ letterSpacing: 8, fontSize: 20 }} />
    <Button label={label} disabled={f.v.code.length !== 6 || f.v.currentCode.length !== 6} onPress={onConfirm} /><Button kind="outline" label="Cancel" onPress={onCancel} />
  </>
)
const Phone = ({ me }: { me: Me }) => {
  const f = useForm({ phone: '', code: '', currentCode: '' }), [otp, setOtp] = useState<Both | null>(null)
  const send = async () => { const r = await f.submit(requestOtpSchema, f.v, (d) => api.post<Both>('/me/phone/request', d)); if (r) { f.setV((v) => ({ ...v, code: '', currentCode: '' })); setOtp(r) } }
  const save = async () => { if (await f.submit(confirmPhoneSchema, f.v, (d) => api.post('/me/phone/confirm', d), 'Number changed')) { setOtp(null); f.setV({ phone: '', code: '', currentCode: '' }) } }
  return <Card><T v="h2">Mobile number</T><T c={C.sub}>+91 {me.phone}</T>{otp ? <TwoCodes otp={otp} me={me} to={`+91 ${f.v.phone}`} f={f} resend={send} label="Confirm new number" onConfirm={save} onCancel={() => setOtp(null)} /> : <><Field label="New number" {...f.bind('phone')} keyboardType="phone-pad" maxLength={15} /><Button kind="soft" label="Change number" disabled={!f.v.phone} onPress={send} /></>}</Card>
}
const Email = ({ me }: { me: Me }) => {
  const f = useForm({ code: '', currentCode: '' }), [otp, setOtp] = useState<Both | null>(null)
  if (!me.email) return null
  const send = async () => { const r = await act(() => api.post<Both>('/me/email/request')); if (r) { f.setV({ code: '', currentCode: '' }); setOtp(r) } }
  const save = async () => { if (await f.submit(confirmEmailSchema, f.v, (d) => api.post('/me/email/confirm', d), 'Email confirmed')) setOtp(null) }
  return <Card><Row between><T v="h2">Email</T><Pill tone={me.emailVerified ? 'success' : 'warning'} label={me.emailVerified ? 'Confirmed' : 'Not confirmed'} /></Row><T c={C.sub}>{me.email}</T>
    {me.emailVerified ? <T v="small" c={C.sub}>We send your reports here. You can also use it to recover your account if you lose your number.</T> : otp ? <TwoCodes otp={otp} me={me} to={me.email} f={f} resend={send} label="Confirm email" onConfirm={save} onCancel={() => setOtp(null)} /> : <><T v="small" c={C.sub}>Confirm it to get your reports by email, and to recover your account if you lose your number.</T><Button kind="soft" label="Confirm email" onPress={send} /></>}</Card>
}
export default function Account() {
  const q = useMe(), set = (x: object) => act(() => api.patch('/me', x))
  return (
    <Screen title="Account details"><Q q={q}>{(me) => <><Details me={me} /><Email key={me.email} me={me} /><Phone me={me} /><Card><T v="h2">Notifications</T><Check label="Booking and report updates" body="Sent to your phone" on={!!me.profile?.pushEnabled} onPress={() => set({ pushEnabled: !me.profile?.pushEnabled })} /><Check label="Health tips" on={!!me.profile?.healthTipsEnabled} onPress={() => set({ healthTipsEnabled: !me.profile?.healthTipsEnabled })} /><Button small kind="soft" label="Turn on push for this phone" onPress={() => act(enablePush, 'Push notifications are on')} /></Card></>}</Q></Screen>
  )
}
