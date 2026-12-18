import { useState } from 'react'
import { View } from 'react-native'
import { BRAND, requestEmailOtpSchema, requestOtpSchema, verifyEmailOtpSchema, verifyOtpSchema } from '@glocal-health/shared'
import { api, saveSession, type Session } from '@/lib/api'
import { C } from '@/lib/theme'
import { Button, Field, Hero, Icon, Link, Row, Screen, T, go, useForm } from '@/ui'
import { OtpEntry, type Otp } from '@/ui/otp'

/** Sign in with a 6-digit code sent to an email address, or to a mobile number by text message. */
export default function SignIn() {
  const f = useForm({ email: '', phone: '', code: '' })
  const [by, setBy] = useState<'email' | 'phone'>('email')
  const [otp, setOtp] = useState<Otp | null>(null)
  const email = by === 'email'
  const send = async () => {
    const r = email
      ? await f.submit(requestEmailOtpSchema, { email: f.v.email }, (d) => api.post<Otp>('/auth/otp/request', d))
      : await f.submit(requestOtpSchema, { phone: f.v.phone }, (d) => api.post<Otp>('/auth/otp/request', d))
    if (r) { f.set('code', ''); setOtp(r) }
  }
  const verify = async () => {
    const s = email
      ? await f.submit(verifyEmailOtpSchema, { email: f.v.email, code: f.v.code }, (d) => api.post<Session>('/auth/otp/verify', d))
      : await f.submit(verifyOtpSchema, { phone: f.v.phone, code: f.v.code }, (d) => api.post<Session>('/auth/otp/verify', d))
    if (s) await saveSession(s)
  }
  const switchTo = (next: 'email' | 'phone') => { setBy(next); setOtp(null); f.set('code', '') }
  return (
    <Screen>
      <Hero style={{ padding: 26, gap: 14 }}>
        <Row><Icon name="heart-pulse" size={30} color={C.white} /><T v="h2" c={C.white}>{BRAND.name}</T></Row>
        <T v="h1" c={C.white} style={{ fontSize: 30, lineHeight: 37 }}>{BRAND.tagline}</T>
        {['A trained collector comes to you', 'Every value explained in plain words', 'Doctors and dietitians when you need them'].map((x) => <Row key={x}><Icon name="check-circle" size={18} color="#BFE6E1" /><T c={C.white} v="small">{x}</T></Row>)}
      </Hero>
      <View style={{ gap: 14, marginTop: 8 }}>
        <T v="h1">{otp ? 'Check your code' : 'Sign in or join'}</T>
        {otp ? (
          <>
            <OtpEntry otp={otp} to={email ? f.v.email.trim() : `+91 ${f.v.phone}`} value={f.v.code} onChange={(x) => f.set('code', x)} resend={send} />
            {email && !otp.demoCode && <T v="small" c={C.sub}>It can take a minute to arrive. Check your spam folder too.</T>}
            <Button label="Continue" disabled={f.v.code.length !== 6} onPress={verify} />
            <Button kind="outline" label={email ? 'Use a different email' : 'Use a different number'} onPress={() => setOtp(null)} />
          </>
        ) : email ? (
          <>
            <Field label="Email" {...f.bind('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={254} placeholder="you@example.com" onSubmitEditing={send} />
            <Button label="Email me a code" onPress={send} />
            <Row style={{ justifyContent: 'center' }}><Link label="Use mobile number instead" onPress={() => switchTo('phone')} /></Row>
          </>
        ) : (
          <>
            <Field label="Mobile number" {...f.bind('phone')} keyboardType="phone-pad" autoComplete="tel" maxLength={15} placeholder="10-digit number" onSubmitEditing={send} />
            <Button label="Get a code" onPress={send} />
            <Row style={{ justifyContent: 'center' }}><Link label="Use email instead" onPress={() => switchTo('email')} /></Row>
            <Row style={{ justifyContent: 'center' }}><Link label="I no longer have my number" onPress={() => go('/recover')} /></Row>
          </>
        )}
      </View>
    </Screen>
  )
}
