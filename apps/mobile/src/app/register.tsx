import { CONSENTS, istDateKey, registerSchema, type ConsentPurpose } from '@glocal-health/shared'
import { api, saveSession } from '@/lib/api'
import { useSession } from '@/lib/store'
import { C } from '@/lib/theme'
import type { Gender } from '@/lib/types'
import { Button, Card, Check, Chips, Field, Link, Row, Screen, T, act, useForm } from '@/ui'
import { useMe } from '@/ui/cards'
import { DateField } from '@/ui/date-field'

export const GENDERS = [['FEMALE', 'Female'], ['MALE', 'Male'], ['OTHER', 'Other']] as const
export default function Register() {
  const session = useSession((s) => s.session)!
  // Someone who joined with an email code already has a confirmed address.
  const joinedByEmail = !!useMe().data?.emailVerified
  const f = useForm({ fullName: '', email: '', gender: null as Gender | null, dateOfBirth: '', referralCode: '', consents: { HEALTH_DATA: false, AI_ANALYSIS: false, MARKETING: false } as Record<ConsentPurpose, boolean> })
  const save = async () => {
    const r = await f.submit(registerSchema, { ...f.v, email: f.v.email.trim() || undefined, referralCode: f.v.referralCode.trim() || undefined }, (d) => api.post('/me/register', d))
    if (r) await saveSession({ ...session, needsProfile: false })
  }
  const leave = async () => { await act(() => api.post('/auth/logout')); await saveSession(null) }
  return (
    <Screen footer={<Button label="Create my account" onPress={save} />}>
      <Row between><T v="h1">About you</T><Link label="Sign out" onPress={leave} /></Row>
      <T c={C.sub}>Your age and sex decide which reference ranges apply to your results.</T>
      <Field label="Full name" {...f.bind('fullName')} autoComplete="name" />
      <T v="small">Sex</T><Chips wrap options={GENDERS} value={f.v.gender} onChange={(x) => f.set('gender', x)} />
      {f.errors.gender && <T v="small" c={C.danger}>{f.errors.gender}</T>}
      <DateField label="Date of birth" value={f.v.dateOfBirth} onChange={(x) => f.set('dateOfBirth', x)} max={istDateKey()} min="1900-01-01" error={f.errors.dateOfBirth} />
      {!joinedByEmail && <Field label="Email (optional)" hint="Once you confirm it in Account details, we send your reports there and it can recover your account" {...f.bind('email')} keyboardType="email-address" autoCapitalize="none" />}
      <Field label="Referral code (optional)" {...f.bind('referralCode')} autoCapitalize="characters" maxLength={16} />
      <Card>
        <T v="h2">Your choices</T>
        {(Object.keys(CONSENTS) as ConsentPurpose[]).map((k) => <Check key={k} label={`${CONSENTS[k].title}${CONSENTS[k].required ? ' (needed)' : ''}`} body={CONSENTS[k].body} on={f.v.consents[k]} onPress={() => f.set('consents', { ...f.v.consents, [k]: !f.v.consents[k] })} />)}
        {f.errors.consents && <T v="small" c={C.danger}>{f.errors.consents}</T>}
      </Card>
    </Screen>
  )
}
