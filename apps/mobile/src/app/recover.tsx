import { useState } from 'react'
import { recoverCompleteSchema, recoverPhoneSchema, recoverStartSchema, recoverVerifySchema } from '@glocal-health/shared'
import { api, saveSession, type Session } from '@/lib/api'
import { C } from '@/lib/theme'
import { Button, Field, Screen, T, useForm } from '@/ui'
import { OtpEntry, type Otp } from '@/ui/otp'

/** Prove the email on file, then the new number. */
export default function Recover() {
  const f = useForm({ email: '', phone: '', code: '', recoveryToken: '' })
  const [step, setStep] = useState<'email' | 'emailCode' | 'phone' | 'phoneCode'>('email')
  const [otp, setOtp] = useState<Otp | null>(null)
  const sent = (o: Otp | undefined, next: typeof step) => { if (o) { setOtp(o); f.set('code', ''); setStep(next) } }
  const start = async () => sent(await f.submit(recoverStartSchema, f.v, (d) => api.post<Otp>('/auth/recover/start', d)), 'emailCode')
  const verify = async () => {
    const r = await f.submit(recoverVerifySchema, f.v, (d) => api.post<{ recoveryToken: string }>('/auth/recover/verify', d))
    if (r) { f.set('recoveryToken', r.recoveryToken); setStep('phone') }
  }
  const phone = async () => sent(await f.submit(recoverPhoneSchema, f.v, (d) => api.post<Otp>('/auth/recover/phone', d)), 'phoneCode')
  const finish = async () => { const s = await f.submit(recoverCompleteSchema, f.v, (d) => api.post<Session>('/auth/recover/complete', d)); if (s) await saveSession(s) }
  return (
    <Screen title="Recover your account">
      {step === 'email' && <><T c={C.sub}>Enter the confirmed email on your account. We will send a code to it.</T><Field label="Email" {...f.bind('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" /><Button label="Send code" onPress={start} /></>}
      {step === 'emailCode' && otp && <><OtpEntry otp={otp} to={f.v.email} value={f.v.code} onChange={(x) => f.set('code', x)} resend={start} /><T v="small" c={C.sub}>If no code arrives, this email is not on an account or was never confirmed.</T><Button label="Continue" disabled={f.v.code.length !== 6} onPress={verify} /></>}
      {step === 'phone' && <><T c={C.sub}>Email confirmed. Which number should we move your account to?</T><Field label="New mobile number" {...f.bind('phone')} keyboardType="phone-pad" maxLength={15} /><Button label="Send code" onPress={phone} /></>}
      {step === 'phoneCode' && otp && <><OtpEntry otp={otp} to={`+91 ${f.v.phone}`} value={f.v.code} onChange={(x) => f.set('code', x)} resend={phone} /><Button label="Move my account" disabled={f.v.code.length !== 6} onPress={finish} /></>}
    </Screen>
  )
}
