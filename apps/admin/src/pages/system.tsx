import { ROLE_LABELS, formatMoney, staffSchema, type RoleKey } from '@glocal-health/shared'
import { useState } from 'react'
import { qs, request, splitList, useAct, useGet, useSession, when, type ApiError } from '../lib'
import { Badge, Button, Check, Dialog, Empty, Field, Input, Load, Page, Pager, Panel, SearchBox, Select, State, Table, Textarea, useFilters, words } from '../ui'

// ───────────── Staff ─────────────

const errorsOf = (e: ApiError | null) => Object.fromEntries((e?.details ?? []).map((d) => [d.path, d.message]))
const NewStaff = ({ onClose }: { onClose: () => void }) => {
  const [v, setV] = useState<Record<string, string>>({ role: 'OPS_MANAGER' }), [local, setLocal] = useState<Record<string, string>>({})
  const labs = useGet(v.role === 'COLLECTOR' ? '/admin/catalog/laboratories?kind=LAB&limit=100' : null), docs = useGet(v.role === 'DOCTOR' ? '/admin/catalog/doctors?limit=200' : null)
  const save = useAct((b: object) => request('POST', '/admin/staff', b), { done: 'Staff member added', then: onClose, fail: () => {} })
  const err: Record<string, string> = { ...errorsOf(save.error), ...local }
  const put = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  const submit = () => {
    const r = staffSchema.safeParse({ ...Object.fromEntries(Object.entries(v).filter(([, x]) => x)), pincodes: v.role === 'COLLECTOR' && v.pincodes ? splitList(v.pincodes) : undefined })
    setLocal(r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path[0] === 'pincodes' ? 'pincodes' : i.path.join('.'), i.code === 'invalid_type' ? 'This is needed' : i.message])))
    if (r.success) save.mutate(r.data)
  }
  return (
    <Dialog title="Add a staff member" onClose={onClose}><form noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
      <div className="form">
        <Field wide label="Role" error={err.role}><Select value={v.role} onChange={put('role')} options={(Object.keys(ROLE_LABELS) as RoleKey[]).filter((r) => r !== 'CUSTOMER').map((r) => [r, ROLE_LABELS[r]])} /></Field>
        <Field wide label="Full name" error={err.fullName}><Input value={v.fullName ?? ''} onChange={put('fullName')} /></Field>
        <Field label="Email" error={err.email}><Input type="email" value={v.email ?? ''} onChange={put('email')} /></Field><Field label="Mobile" error={err.phone}><Input type="tel" value={v.phone ?? ''} onChange={put('phone')} /></Field>
        <Field wide label="First password" error={err.password} hint="At least 12 characters. Share it privately."><Input type="password" autoComplete="new-password" value={v.password ?? ''} onChange={put('password')} /></Field>
        {v.role === 'COLLECTOR' && <><Field label="Laboratory" error={err.laboratoryId}><Select blank="Choose" value={v.laboratoryId ?? ''} onChange={put('laboratoryId')} options={labs.data?.items.map((l: any) => [l.id, l.name]) ?? []} /></Field><Field label="Vehicle" error={err.vehicle}><Input value={v.vehicle ?? ''} onChange={put('vehicle')} /></Field><Field wide label="Pincodes covered" error={err.pincodes} hint="Separate with commas. Leave empty to cover every pincode the laboratory serves."><Textarea rows={2} value={v.pincodes ?? ''} onChange={put('pincodes')} /></Field></>}
        {v.role === 'DOCTOR' && <Field wide label="Doctor profile" error={err.doctorId} hint="Create the profile under Doctors first."><Select blank="Choose" value={v.doctorId ?? ''} onChange={put('doctorId')} options={docs.data?.items.filter((d: any) => !d.userId).map((d: any) => [d.id, d.name]) ?? []} /></Field>}
      </div>
      {save.error && !save.error.details && <p className="err" role="alert" style={{ color: 'var(--bad)', marginTop: 12 }}>{save.error.message}</p>}
      <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind="primary" type="submit" busy={save.isPending}>Add staff member</Button></div>
    </form></Dialog>
  )
}
const EditStaff = ({ u, onClose }: { u: any; onClose: () => void }) => {
  const office = !['COLLECTOR', 'DOCTOR'].includes(u.role)
  const [status, setStatus] = useState(u.status), [role, setRole] = useState(u.role), [password, setPassword] = useState('')
  const save = useAct(() => request('PATCH', `/admin/staff/${u.id}`, { ...(status !== u.status && { status }), ...(role !== u.role && { role }), ...(password && { password }) }), { done: 'Saved. They need to sign in again.', then: onClose })
  return (
    <Dialog title={u.name ?? u.email} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="stack">
        <Field label="Access"><Select value={status} onChange={(e) => setStatus(e.target.value)} options={[['ACTIVE', 'Active'], ['SUSPENDED', 'Suspended']]} /></Field>
        {office && <Field label="Role"><Select value={role} onChange={(e) => setRole(e.target.value)} options={(['SUPER_ADMIN', 'ADMIN', 'OPS_MANAGER', 'LAB_MANAGER', 'PATHOLOGIST'] as const).map((r) => [r, ROLE_LABELS[r]])} /></Field>}
        <Field label="New password" hint="Leave empty to keep the current one."><Input type="password" autoComplete="new-password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      </div>
      <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind="primary" type="submit" busy={save.isPending} disabled={status === u.status && role === u.role && !password}>Save</Button></div>
    </form></Dialog>
  )
}
export const Staff = () => {
  const f = useFilters(), q = useGet(`/admin/staff${qs({ q: f.get('q'), role: f.get('role'), page: f.page })}`, { keep: true }), { me } = useSession(), [add, setAdd] = useState(false), [edit, setEdit] = useState<any>(null)
  return (
    <Page title="Staff" actions={<Button kind="primary" onClick={() => setAdd(true)}>Add staff member</Button>}>
      <div className="toolbar"><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Name, phone or email" /><Select aria-label="Role" blank="All roles" value={f.get('role')} onChange={(e) => f.set({ role: e.target.value })} options={(Object.keys(ROLE_LABELS) as RoleKey[]).filter((r) => r !== 'CUSTOMER').map((r) => [r, ROLE_LABELS[r]])} /></div>
      <Load q={q}>{(d) => <><Panel flush><Table label="Staff" rows={d.items} empty={{ title: 'No staff match' }} cols={[
        { head: 'Name', cell: (u) => <><div className="strong">{u.name ?? 'No name'}</div><div className="muted small-text">{u.email}</div></> }, { head: 'Role', cell: (u) => ROLE_LABELS[u.role as RoleKey] }, { head: 'Phone', hide: true, cell: (u) => u.phone ?? 'None' }, { head: 'Last sign-in', hide: true, cell: (u) => (u.lastLoginAt ? when(u.lastLoginAt) : 'Never') }, { head: 'Status', cell: (u) => <State value={u.status} /> },
        { head: 'Action', cell: (u) => (u.id === me?.id ? <span className="muted small-text">You</span> : <Button small onClick={() => setEdit(u)}>Edit</Button>) },
      ]} /></Panel><Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} /></>}</Load>
      {add && <NewStaff onClose={() => setAdd(false)} />}{edit && <EditStaff u={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}

// ───────────── Roles ─────────────

const RoleCard = ({ role, permissions }: { role: any; permissions: { key: string; description: string }[] }) => {
  const [on, setOn] = useState<string[]>(role.permissions), locked = role.key === 'SUPER_ADMIN'
  const save = useAct(() => request('PUT', `/admin/roles/${role.id}`, { permissions: on }), { done: `${role.name} updated` })
  const changed = [...on].sort().join() !== [...role.permissions].sort().join()
  return (
    <Panel title={role.name} actions={<span className="row"><span className="muted small-text">{role.users} {role.users === 1 ? 'person' : 'people'}</span>{locked ? <Badge>Cannot be changed</Badge> : <Button small kind={changed ? 'primary' : 'plain'} disabled={!changed} busy={save.isPending} onClick={() => save.mutate()}>Save</Button>}</span>}>
      <div className="perm">{permissions.map((p) => <Check key={p.key} label={p.description} disabled={locked} checked={on.includes(p.key)} onChange={(e) => setOn(e.target.checked ? [...on, p.key] : on.filter((x) => x !== p.key))} />)}</div>
    </Panel>
  )
}
export const Roles = () => {
  const q = useGet('/admin/roles')
  return <Page title="Roles" sub="Changes apply to everyone with the role on their next request."><Load q={q}>{(d) => <div className="stack">{d.roles.filter((r: any) => r.key !== 'CUSTOMER').map((r: any) => <RoleCard key={r.id + r.permissions.length} role={r} permissions={d.permissions} />)}</div>}</Load></Page>
}

// ───────────── Audit ─────────────

const detail = (meta: object) => Object.entries(meta).filter(([, v]) => v !== false && v != null).map(([k, v]) => `${words(k.replace(/([A-Z])/g, ' $1'))}: ${k === 'total' ? formatMoney(Number(v)) : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : /^[A-Z_]+$/.test(String(v)) ? words(String(v)) : v}`).join(', ').slice(0, 160)
export const Audit = () => {
  const f = useFilters(), q = useGet(`/admin/audit${qs({ q: f.get('q'), page: f.page })}`, { keep: true })
  return (
    <Page title="Audit log" sub="Entries cannot be edited or deleted.">
      <div className="toolbar"><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Action or record ID" /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Audit log" rows={d.items} empty={{ title: 'No entries match' }} cols={[{ head: 'Time', cell: (a) => <span className="nowrap">{when(a.createdAt)}</span> }, { head: 'Who', cell: (a) => a.actor }, { head: 'Action', cell: (a) => words(a.action.replace(/\./g, ' ')) }, { head: 'Record', cell: (a) => <><div>{words(a.entity)}</div><div className="muted code nowrap" title={a.entityId}>{a.entityId?.slice(0, 8)}</div></> }, { head: 'Details', hide: true, cell: (a) => a.meta ? <span className="muted small-text">{detail(a.meta)}</span> : null }, { head: 'IP', hide: true, cell: (a) => <span className="code">{a.ip}</span> }]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
    </Page>
  )
}

// ───────────── Broadcasts ─────────────

export const Broadcasts = () => {
  const blank = { title: '', body: '', link: '', audience: 'ALL' }
  const q = useGet<any[]>('/admin/notifications/broadcasts'), [v, setV] = useState(blank), [ask, setAsk] = useState(false)
  const send = useAct(() => request('POST', '/admin/notifications/broadcast', { ...v, link: v.link || undefined }), { done: 'Sending now', then: () => { setV(blank); setAsk(false) } })
  const put = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  return (
    <Page title="Notifications" sub="Goes to the app inbox, and to phones that allow push. Only people who agreed to offers receive it.">
      <div className="grid-2">
        <Panel title="New message"><form className="stack" onSubmit={(e) => { e.preventDefault(); setAsk(true) }}>
          <Field label="Title"><Input required maxLength={80} value={v.title} onChange={put('title')} /></Field><Field label="Message" hint={`${v.body.length} of 240`}><Textarea required maxLength={240} value={v.body} onChange={put('body')} /></Field>
          <Field label="Opens" hint="A page in the app, such as /packages. Optional."><Input pattern="/.*" maxLength={120} value={v.link} onChange={put('link')} /></Field>
          <Field label="Send to"><Select value={v.audience} onChange={put('audience')} options={[['ALL', 'All customers'], ['SUBSCRIBERS', 'Plan members']]} /></Field><div><Button kind="primary" type="submit">Review and send</Button></div>
        </form></Panel>
        <Panel title="Sent">{<Load q={q}>{(rows) => rows.length === 0 ? <Empty title="Nothing sent yet" /> : <>{rows.map((r) => <div className="item" key={r.id}><div><div className="strong">{r.title}</div><div className="muted small-text">{r.body}</div></div><span className="muted small-text" style={{ whiteSpace: 'nowrap' }}>{when(r.at)}</span></div>)}</>}</Load>}</Panel>
      </div>
      {ask && <Dialog title="Send this message?" onClose={() => setAsk(false)}><p className="strong">{v.title}</p><p className="lead">{v.body}</p><p>It goes to {v.audience === 'ALL' ? 'all customers' : 'plan members'} who agreed to offers. You cannot take it back.</p><div className="dialog-foot"><Button onClick={() => setAsk(false)}>Go back</Button><Button kind="primary" busy={send.isPending} onClick={() => send.mutate()}>Send message</Button></div></Dialog>}
    </Page>
  )
}
