import { useState } from 'react'
import { View } from 'react-native'
import { BLOOD_GROUPS, RELATIONS, ageFrom, familyGrantSchema, familyMemberSchema, istDateKey } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { plural, title } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Access, Family as Fam, Gender, Member } from '@/lib/types'
import { Button, Card, Check, Chips, Field, IconTile, Link, Pill, Q, Row, Screen, Section, T, act, useForm, useGet } from '@/ui'
import { DateField } from '@/ui/date-field'
import { confirm } from '@/ui/dialog'
import { GENDERS } from './register'

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const can = (a: Access) => [a.canViewReports && 'see reports', a.canBook && 'book tests', a.canManageHealth && 'update health records'].filter(Boolean).join(', ')
const Edit = ({ m, done }: { m?: Member; done: () => void }) => {
  const self = m?.relation === 'SELF'
  const f = useForm({ relation: m?.relation ?? '', fullName: m?.fullName ?? '', gender: m?.gender ?? (null as Gender | null), dateOfBirth: m?.dateOfBirth.slice(0, 10) ?? '', bloodGroup: m?.bloodGroup ?? null, heightCm: m?.heightCm ? String(m.heightCm) : '', conditions: m?.conditions.join(', ') ?? '', allergies: m?.allergies.join(', ') ?? '' })
  const save = async () => {
    const health = { bloodGroup: f.v.bloodGroup, heightCm: f.v.heightCm ? Number(f.v.heightCm) : null, conditions: list(f.v.conditions), allergies: list(f.v.allergies) }
    const ok = m ? await f.submit(familyMemberSchema.partial(), self ? health : { ...f.v, ...health }, (d) => api.patch(`/family/${m.id}`, d), 'Saved') : await f.submit(familyMemberSchema, { ...f.v, ...health }, (d) => api.post('/family', d), 'Added to your family')
    if (ok) done()
  }
  return (
    <Card><T v="h2">{m ? `Edit ${m.fullName}` : 'Add a family member'}</T>
      {!self && <><T v="small">Relation</T><Chips options={RELATIONS.filter((r) => r !== 'SELF').map((r) => [r, title(r)] as const)} value={f.v.relation as 'SPOUSE'} onChange={(x) => f.set('relation', x)} />{f.errors.relation && <T v="small" c={C.danger}>Choose a relation</T>}
        <Field label="Full name" {...f.bind('fullName')} /><T v="small">Sex</T><Chips wrap options={GENDERS} value={f.v.gender} onChange={(x) => f.set('gender', x)} />{f.errors.gender && <T v="small" c={C.danger}>Please choose one</T>}
        <DateField label="Date of birth" value={f.v.dateOfBirth} onChange={(x) => f.set('dateOfBirth', x)} max={istDateKey()} error={f.errors.dateOfBirth} /></>}
      <T v="small">Blood group (optional)</T><Chips options={BLOOD_GROUPS.map((b) => [b, b] as const)} value={f.v.bloodGroup as 'A+'} onChange={(x) => f.set('bloodGroup', x === f.v.bloodGroup ? null : x)} />
      <Field label="Height in cm (optional)" {...f.bind('heightCm')} keyboardType="decimal-pad" /><Field label="Health conditions (optional)" hint="Separate with commas" {...f.bind('conditions')} /><Field label="Allergies (optional)" hint="Separate with commas" {...f.bind('allergies')} />
      <Button label="Save" onPress={save} /><Button kind="outline" label="Cancel" onPress={done} /></Card>
  )
}
const ShareForm = ({ m, done }: { m: Member; done: () => void }) => {
  const f = useForm({ phone: '', canViewReports: true, canBook: true, canManageHealth: false })
  return <Card><T v="h2">Share access to {m.fullName}</T><T v="small" c={C.sub}>They need an account first, and must accept. You can stop sharing at any time.</T><Field label="Their mobile number" {...f.bind('phone')} keyboardType="phone-pad" maxLength={15} />
    {([['canViewReports', 'See reports'], ['canBook', 'Book tests'], ['canManageHealth', 'Update health records']] as const).map(([k, l]) => <Check key={k} label={l} on={f.v[k]} onPress={() => f.set(k, !f.v[k])} />)}
    <Button label="Send invitation" onPress={async () => { if (await f.submit(familyGrantSchema, f.v, (d) => api.post(`/family/${m.id}/grants`, d), 'Invitation sent')) done() }} /><Button kind="outline" label="Cancel" onPress={done} /></Card>
}
export default function Family() {
  const q = useGet<Fam>('/family'), [mode, setMode] = useState<{ k: 'add' | 'edit' | 'share'; id?: string } | null>(null), close = () => setMode(null)
  const remove = async (m: Member) => { if (await confirm({ title: `Remove ${m.fullName}?`, body: 'Their reports will no longer show in your account.', action: 'Remove', danger: true })) await act(() => api.del(`/family/${m.id}`), 'Removed') }
  return (
    <Screen title="Family">
      {mode?.k === 'add' ? <Edit done={close} /> : <Button kind="soft" icon="account-plus-outline" label="Add a family member" onPress={() => setMode({ k: 'add' })} />}
      <Q q={q}>{(d) => (
        <>
          {d.invites.length > 0 && <Section title="Invitations">{d.invites.map((i) => <Card key={i.id}><T v="h3">{i.from} wants you to help with {i.memberName}</T><T v="small" c={C.sub}>You could {can(i)}.</T><Row><Button small label="Accept" onPress={() => act(() => api.post(`/family/grants/${i.id}/accept`), 'Accepted')} /><Button small kind="outline" label="Decline" onPress={() => act(() => api.del(`/family/grants/${i.id}`))} /></Row></Card>)}</Section>}
          {d.members.map((m) => mode?.id === m.id ? (mode.k === 'edit' ? <Edit key={m.id} m={m} done={close} /> : <ShareForm key={m.id} m={m} done={close} />) : (
            <Card key={m.id}><Row gap={14}><IconTile icon="account" size={50} /><View style={{ flex: 1 }}><T v="h3">{m.fullName}</T><T v="small" c={C.sub}>{m.relation === 'SELF' ? (m.isOwner ? 'You' : 'Account holder') : title(m.relation)} · {plural(ageFrom(m.dateOfBirth), 'year')}{m.bloodGroup ? ` · ${m.bloodGroup}` : ''}</T></View>{m.sharedBy && <Pill tone="info" label={`From ${m.sharedBy.split(' ')[0]}`} />}</Row>
              {m.conditions.length > 0 && <T v="small">Conditions: {m.conditions.join(', ')}</T>}{m.allergies.length > 0 && <T v="small">Allergies: {m.allergies.join(', ')}</T>}
              {!m.isOwner && <T v="small" c={C.sub}>You can {can(m.access)}.</T>}
              {m.grants.map((g) => <Row key={g.id} between><T v="small" style={{ flex: 1 }}>{g.name}{g.accepted ? '' : ' (invited)'} can {can(g)}</T><Link label="Stop" color={C.danger} onPress={() => act(() => api.del(`/family/grants/${g.id}`), 'Access removed')} /></Row>)}
              {m.isOwner && <Row gap={20}><Link label="Edit" onPress={() => setMode({ k: 'edit', id: m.id })} /><Link label="Share access" onPress={() => setMode({ k: 'share', id: m.id })} />{m.relation !== 'SELF' && <Link label="Remove" color={C.danger} onPress={() => remove(m)} />}</Row>}</Card>
          ))}
        </>
      )}</Q>
    </Screen>
  )
}
