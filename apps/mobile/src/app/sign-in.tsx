import { useState } from 'react'
import { View } from 'react-native'
import { BRAND, requestOtpSchema, verifyOtpSchema } from '@glocal-health/shared'
import { api, saveSession, type Session } from '@/lib/api'
import { C } from '@/lib/theme'
import { Button, Field, Hero, Icon, Link, Row, Screen, T, go, useForm } from '@/ui'
import { OtpEntry, type Otp } from '@/ui/otp'

export default function SignIn() {
  const f = useForm({ phone: '', code: '' })
  const [otp, setOtp] = useState<Otp | null>(null)
  const send = async () => {
    const r = await f.submit(requestOtpSchema, { phone: f.v.phone }, (d) => api.post<Otp>('/auth/otp/request', d))
    if (r) { f.set('code', ''); setOtp(r) }
  }
  const verify = async () => {
    const s = await f.submit(verifyOtpSchema, f.v, (d) => api.post<Session>('/auth/otp/verify', d))
    if (s) await saveSession(s)
  }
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
            <OtpEntry otp={otp} to={`+91 ${f.v.phone}`} value={f.v.code} onChange={(x) => f.set('code', x)} resend={send} />
            <Button label="Continue" disabled={f.v.code.length !== 6} onPress={verify} />
            <Button kind="outline" label="Use a different number" onPress={() => setOtp(null)} />
          </>
        ) : (
          <>
            <Field label="Mobile number" {...f.bind('phone')} keyboardType="phone-pad" autoComplete="tel" maxLength={15} placeholder="10-digit number" onSubmitEditing={send} />
            <Button label="Get a code" onPress={send} />
            <Row style={{ justifyContent: 'center' }}><Link label="I no longer have my number" onPress={() => go('/recover')} /></Row>
          </>
        )}
      </View>
    </Screen>
  )
}
