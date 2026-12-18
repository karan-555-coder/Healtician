import { ageFrom, formatMoney } from '@glocal-health/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { day, openLink, qs, request, splitList, time, today, useAct, useCan, useGet, useLive, when } from '../lib'
import { Ask, Badge, BookingBadge, Button, Check, Dialog, Empty, Facts, Field, Input, Load, Page, Pager, Panel, SearchBox, Select, State, Table, Tabs, Textarea, useFilters, words } from '../ui'

// ───────────── Customers ─────────────

export const Customers = () => {
  const f = useFilters(), nav = useNavigate()
  const q = useGet(`/admin/customers${qs({ q: f.get('q'), status: f.get('status'), page: f.page })}`, { keep: true })
  return (
    <Page title="Customers">
      <div className="toolbar"><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Name, phone or email" /><Select aria-label="Status" blank="All accounts" value={f.get('status')} onChange={(e) => f.set({ status: e.target.value })} options={[['ACTIVE', 'Active'], ['SUSPENDED', 'Suspended']]} /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Customers" rows={d.items} onRow={(u) => nav(`/customers/${u.id}`)} empty={{ title: 'No customers match' }} cols={[
          { head: 'Name', cell: (u) => u.profile?.fullName ?? 'Has not finished sign-up' }, { head: 'Phone', cell: (u) => u.phone }, { head: 'City', hide: true, cell: (u) => u.profile?.city ?? <span className="muted">Not given</span> },
          { head: 'Family', num: true, hide: true, cell: (u) => u._count.familyMembers }, { head: 'Bookings', num: true, cell: (u) => u._count.bookings }, { head: 'Joined', hide: true, cell: (u) => day(u.createdAt) }, { head: 'Status', cell: (u) => <State value={u.status} /> },
        ]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
    </Page>
  )
}
/** Operations books while the customer is on the phone. They pay the collector. */
const PhoneBooking = ({ u, onClose }: { u: any; onClose: () => void }) => {
  const nav = useNavigate()
  const [memberId, setMember] = useState<string>(u.familyMembers[0]?.id ?? ''), [addressId, setAddress] = useState<string>(u.addresses[0]?.id ?? '')
  const [text, setText] = useState(''), [picked, setPicked] = useState<{ kind: string; id: string; name: string }[]>([]), [date, setDate] = useState(today()), [slotId, setSlot] = useState('')
  const [key] = useState(() => crypto.randomUUID())
  const pincode = u.addresses.find((a: any) => a.id === addressId)?.pincode
  const found = useGet<{ items: any[] }>(text.trim().length > 1 ? `/catalog/search${qs({ q: text.trim(), limit: 8 })}` : null)
  const slots = useGet<any[]>(pincode ? `/catalog/slots${qs({ pincode, date })}` : null)
  const order = { type: 'HOME_COLLECTION', items: picked.map((p) => ({ kind: p.kind, id: p.id, memberIds: [memberId] })) }
  const price = useQuery({ queryKey: ['phone-quote', u.id, order], enabled: picked.length > 0 && !!memberId, queryFn: () => request('POST', `/admin/customers/${u.id}/quote`, order) as Promise<any> })
  const save = useAct(() => request('POST', `/admin/customers/${u.id}/bookings`, { ...order, addressId, slotId, paymentMethod: 'CASH', idempotencyKey: key, expectedTotal: price.data.total }), { done: 'Booking confirmed. The customer has been told.', then: (b: any) => nav(`/bookings/${b.id}`) })
  return (
    <Dialog title="Book for this customer" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <div className="form">
          <Field label="Person"><Select value={memberId} onChange={(e) => setMember(e.target.value)} options={u.familyMembers.map((m: any) => [m.id, m.fullName])} /></Field>
          <Field label="Address"><Select value={addressId} onChange={(e) => { setAddress(e.target.value); setSlot('') }} options={u.addresses.map((a: any) => [a.id, `${a.label}, ${a.pincode}`])} /></Field>
          <Field wide label="Find a test or package"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Thyroid, full body" /></Field>
        </div>
        {found.data?.items.filter((i) => !i.modality && !picked.some((p) => p.id === i.id)).slice(0, 5).map((i) => <button type="button" key={i.id} className="item pick" onClick={() => { setPicked([...picked, { kind: i.kind, id: i.id, name: i.name }]); setText('') }}><span>{i.name}</span><span className="num">{formatMoney(i.discountedPrice)}</span></button>)}
        {picked.map((p) => <div className="item" key={p.id}><span className="strong">{p.name}</span><Button small onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>Remove</Button></div>)}
        <div className="form">
          <Field label="Day"><Input type="date" min={today()} value={date} onChange={(e) => { setDate(e.target.value); setSlot('') }} /></Field>
          <Field label="Time"><Select blank={slots.data?.some((s) => s.available) ? 'Choose a time' : 'No free time that day'} value={slotId} onChange={(e) => setSlot(e.target.value)} options={(slots.data ?? []).filter((s) => s.available).map((s) => [s.id, `${time(s.startAt)} to ${time(s.endAt)}`])} /></Field>
        </div>
        {price.error && <p className="err">{price.error.message}</p>}
        {price.data && picked.length > 0 && <p className="lead">To pay at the visit: <b>{formatMoney(price.data.total)}</b>{price.data.fastingHours > 0 && `. Tell them to fast for ${price.data.fastingHours} hours.`}</p>}
        <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind="primary" type="submit" disabled={!slotId || !picked.length || !price.data || price.isFetching} busy={save.isPending}>Confirm booking</Button></div>
      </form>
    </Dialog>
  )
}

export const Customer = () => {
  const { id } = useParams(), can = useCan(), nav = useNavigate()
  const q = useGet(`/admin/customers/${id}`), [ask, setAsk] = useState(false), [booking, setBooking] = useState(false)
  const set = useAct((status: string) => request('POST', `/admin/customers/${id}/status`, { status }), { done: 'Account updated', then: () => setAsk(false) })
  return <Load q={q}>{(u) => {
    const active = u.status === 'ACTIVE'
    return (
      <Page title={u.profile?.fullName ?? u.phone} sub={`Customer since ${day(u.createdAt)}`} actions={<><State value={u.status} />{can('bookings.manage') && active && <Button kind="primary" disabled={!u.familyMembers.length || !u.addresses.length} title={u.addresses.length && u.familyMembers.length ? undefined : 'The customer needs a profile and a saved address first'} onClick={() => setBooking(true)}>Book by phone</Button>}{can('customers.manage') && <Button onClick={() => setAsk(true)}>{active ? 'Suspend account' : 'Restore account'}</Button>}</>}>
        <div className="split">
          <div className="stack">
            <Panel title="Bookings" flush><Table label="Bookings" rows={u.bookings} onRow={can('bookings.read') ? (b: any) => nav(`/bookings/${b.id}`) : undefined} empty={{ title: 'No bookings yet' }} cols={[{ head: 'Code', cell: (b: any) => <span className="code">{b.code}</span> }, { head: 'Visit', cell: (b: any) => when(b.scheduledStart) }, { head: 'Status', cell: (b: any) => <BookingBadge status={b.status} /> }, { head: 'Total', num: true, cell: (b: any) => formatMoney(b.total) }]} /></Panel>
            <Panel title="Family members" flush><Table label="Family members" rows={u.familyMembers} empty={{ title: 'No family members' }} cols={[{ head: 'Name', cell: (m: any) => m.fullName }, { head: 'Relation', cell: (m: any) => words(m.relation) }, { head: 'Age', num: true, cell: (m: any) => ageFrom(new Date(m.dateOfBirth)) }, { head: 'Sex', cell: (m: any) => words(m.gender) }]} /></Panel>
          </div>
          <div className="stack">
            <Panel title="Contact"><Facts rows={[['Phone', u.phone], ['Email', u.email ?? 'None'], ['City', u.profile?.city ?? 'Not given'], ['Last sign-in', when(u.lastLoginAt)], ['Plan', u.subscriptions[0]?.plan.name ?? 'None'], ['Referral code', u.referralCode]]} /></Panel>
            <Panel title="Addresses">{u.addresses.length === 0 ? <p className="muted">None saved.</p> : u.addresses.map((a: any) => <div className="item" key={a.id}><div><div className="strong">{a.label}</div><div className="muted small-text">{[a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(', ')}</div></div></div>)}</Panel>
            {u.tickets.length > 0 && <Panel title="Support">{u.tickets.map((t: any) => <div className="item" key={t.id}>{can('support.manage') ? <Link to={`/support/${t.id}`}>{t.subject}</Link> : t.subject}<State value={t.status} /></div>)}</Panel>}
          </div>
        </div>
        {booking && <PhoneBooking u={u} onClose={() => setBooking(false)} />}
        {ask && <Ask title={active ? 'Suspend this account?' : 'Restore this account?'} text={active ? 'They are signed out everywhere and cannot sign in. Their data is kept.' : 'They can sign in again.'} confirm={active ? 'Suspend account' : 'Restore account'} danger={active} busy={set.isPending} onClose={() => setAsk(false)} onYes={() => set.mutate(active ? 'SUSPENDED' : 'ACTIVE')} />}
      </Page>
    )
  }}</Load>
}

// ───────────── Collectors ─────────────

const EditCollector = ({ c, onClose }: { c: any; onClose: () => void }) => {
  const labs = useGet('/admin/catalog/laboratories?kind=LAB&limit=100')
  const [v, setV] = useState({ vehicle: c.vehicle ?? '', certification: c.certification ?? '', laboratoryId: c.laboratoryId, active: c.active, pincodes: c.pincodes.join(', ') })
  const save = useAct(() => request('PATCH', `/admin/collectors/${c.id}`, { ...(v.vehicle && { vehicle: v.vehicle }), ...(v.certification && { certification: v.certification }), active: v.active, ...(v.laboratoryId !== c.laboratoryId && { laboratoryId: v.laboratoryId }), ...(v.pincodes !== c.pincodes.join(', ') && { pincodes: splitList(v.pincodes) }) }), { done: 'Collector updated', then: onClose })
  return (
    <Dialog title={c.name} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="stack">
        <Field label="Laboratory"><Select value={v.laboratoryId} onChange={(e) => setV({ ...v, laboratoryId: e.target.value })} options={labs.data?.items.map((l: any) => [l.id, l.name]) ?? [[c.laboratoryId, c.laboratory.name]]} /></Field>
        <Field label="Pincodes covered" hint="Separate with commas. Leave empty to cover every pincode the laboratory serves."><Textarea rows={2} value={v.pincodes} onChange={(e) => setV({ ...v, pincodes: e.target.value })} /></Field>
        <Field label="Vehicle"><Input maxLength={60} value={v.vehicle} onChange={(e) => setV({ ...v, vehicle: e.target.value })} /></Field>
        <Field label="Certification"><Input maxLength={80} value={v.certification} onChange={(e) => setV({ ...v, certification: e.target.value })} /></Field>
        <Check label="Can receive new jobs" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />
      </div>
      <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind="primary" type="submit" busy={save.isPending}>Save</Button></div>
    </form></Dialog>
  )
}
export const Collectors = () => {
  const f = useFilters(), q = useGet(`/admin/collectors${qs({ q: f.get('q'), page: f.page })}`, { keep: true }), can = useCan(), [edit, setEdit] = useState<any>(null)
  return (
    <Page title="Collectors" sub={`${q.data ? `${q.data.covered} of ${q.data.served} pincodes have a collector. ` : ''}${can('roles.manage') ? 'Add a collector under Staff.' : ''}`}>
      <div className="toolbar"><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Pincode, district, name or phone" /></div>
      <Load q={q}>{(d) => <><Panel flush><Table label="Collectors" rows={d.items} onRow={can('collectors.manage') ? setEdit : undefined} empty={f.get('q') ? { title: 'No collectors match' } : { title: 'No collectors yet', text: 'A super admin can add one under Staff.' }} cols={[
        { head: 'Name', cell: (c) => c.name }, { head: 'ID', cell: (c) => <span className="code">{c.employeeCode}</span> }, { head: 'Phone', cell: (c) => c.phone }, { head: 'Covers', cell: (c) => c.pincodes.length === 0 ? 'Whole laboratory' : <><div>{c.pincodes.slice(0, 3).join(', ')}{c.pincodes.length > 3 && ` and ${c.pincodes.length - 3} more`}</div><div className="muted small-text">{c.districts.join(', ')}</div></> }, { head: 'Laboratory', hide: true, cell: (c) => c.laboratory.name },
        { head: 'Open', num: true, cell: (c) => c.open }, { head: 'Done', num: true, hide: true, cell: (c) => c.completed }, { head: 'Rating', num: true, hide: true, cell: (c) => (c.ratingCount ? `${c.rating.toFixed(1)} (${c.ratingCount})` : 'New') }, { head: 'Status', cell: (c) => !c.active ? <Badge tone="danger">Inactive</Badge> : c.online ? <Badge tone="success">On duty</Badge> : <Badge>Off duty</Badge> },
      ]} /></Panel><Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} /></>}</Load>
      {edit && <EditCollector c={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}

// ───────────── Payments ─────────────

export const Payments = () => {
  const f = useFilters(), can = useCan(), [pick, setPick] = useState<any>(null), [amount, setAmount] = useState(''), [reason, setReason] = useState('')
  const q = useGet(`/admin/payments${qs({ q: f.get('q'), status: f.get('status'), page: f.page })}`, { keep: true })
  const refund = useAct(() => request('POST', `/admin/payments/${pick.id}/refund`, { amount: Math.round(Number(amount) * 100), reason }), { done: 'Refund started', then: () => setPick(null) })
  const retry = useAct((id: string) => request('POST', `/admin/refunds/${id}/retry`), { done: 'Trying the refund again' })
  const left = pick ? pick.amount - pick.refundedAmount : 0
  return (
    <Page title="Payments">
      <div className="toolbar"><Tabs label="Status" value={f.get('status')} onChange={(status) => f.set({ status })} items={[['', 'All'], ['PAID', 'Paid'], ['PENDING', 'Pending'], ['FAILED', 'Failed'], ['REFUNDED', 'Refunded']]} /><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Booking, phone or payment ID" /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Payments" rows={d.items} empty={{ title: 'No payments match' }} cols={[
          { head: 'For', cell: (p) => p.booking ? <Link className="code" to={`/bookings/${p.booking.id}`}>{p.booking.code}</Link> : p.consultation ? <span className="code">{p.consultation.code}</span> : p.subscription?.plan.name }, { head: 'Customer', cell: (p) => <>{p.user.profile?.fullName ?? 'Erased'}<div className="muted small-text">{p.user.phone}</div></> },
          { head: 'Date', hide: true, cell: (p) => when(p.paidAt ?? p.createdAt) }, { head: 'Method', cell: (p) => p.provider === 'SANDBOX' ? <Badge tone="warning">Test payment</Badge> : words(p.provider) },
          { head: 'Amount', num: true, cell: (p) => <>{formatMoney(p.amount)}{p.refundedAmount > 0 && <div className="muted small-text">-{formatMoney(p.refundedAmount)}</div>}</> },
          { head: 'Status', cell: (p) => <><State value={p.status} />{p.refunds.some((r: any) => r.status === 'PENDING') && <div className="muted small-text">Refund on its way</div>}</> },
          { head: 'Action', cell: (p) => { const failed = p.refunds.find((r: any) => r.status === 'FAILED'); return !can('payments.refund') ? null : failed ? <Button small busy={retry.isPending} onClick={() => retry.mutate(failed.id)}>Retry refund</Button> : ['PAID', 'PARTIALLY_REFUNDED'].includes(p.status) && p.amount > p.refundedAmount ? <Button small onClick={() => { setPick(p); setAmount(String((p.amount - p.refundedAmount) / 100)); setReason('') }}>Refund</Button> : null } },
        ]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
      {pick && <Dialog title="Refund payment" onClose={() => setPick(null)}><form onSubmit={(e) => { e.preventDefault(); refund.mutate() }}>
        <div className="stack"><Field label="Amount in rupees" hint={`Up to ${formatMoney(left)}`}><Input type="number" min={1} max={left / 100} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Field label="Reason"><Input required minLength={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>{pick.provider === 'CASH' && <p className="demo-note">This was paid in cash, so hand the money back yourself.</p>}</div>
        <div className="dialog-foot"><Button onClick={() => setPick(null)}>Go back</Button><Button kind="danger" type="submit" busy={refund.isPending}>Refund {amount && formatMoney(Math.round(Number(amount) * 100))}</Button></div>
      </form></Dialog>}
    </Page>
  )
}

// ───────────── Support ─────────────

export const Tickets = () => {
  const f = useFilters(), nav = useNavigate(), qc = useQueryClient(), path = `/admin/tickets${qs({ status: f.get('status'), page: f.page })}`
  const q = useGet(path, { keep: true })
  useLive((e) => { if (e === 'ticket') void qc.invalidateQueries({ queryKey: [path] }) })
  return (
    <Page title="Support">
      <div className="toolbar"><Tabs label="Status" value={f.get('status')} onChange={(status) => f.set({ status })} items={[['', 'All'], ['OPEN', 'Open'], ['IN_PROGRESS', 'In progress'], ['RESOLVED', 'Resolved']]} /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Tickets" rows={d.items} onRow={(t) => nav(`/support/${t.id}`)} empty={{ title: 'No tickets here' }} cols={[{ head: 'Subject', cell: (t) => t.subject }, { head: 'Customer', cell: (t) => t.user.profile?.fullName ?? t.user.phone }, { head: 'Topic', hide: true, cell: (t) => words(t.category) }, { head: 'Updated', cell: (t) => when(t.updatedAt) }, { head: 'Status', cell: (t) => <State value={t.status} /> }]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
    </Page>
  )
}
export const TicketPage = () => {
  const { id } = useParams(), qc = useQueryClient(), can = useCan(), path = `/admin/tickets/${id}`
  const q = useGet(path), [text, setText] = useState('')
  useLive((e, d) => { if (e === 'ticket' && d.id === id) void qc.invalidateQueries({ queryKey: [path] }) })
  const send = useAct(() => request('POST', `${path}/messages`, { message: text }), { done: 'Reply sent', then: () => setText('') })
  const mark = useAct((status: string) => request('POST', `${path}/status`, { status }), { done: 'Ticket updated' })
  return <Load q={q}>{(t) => (
    <Page title={t.subject} sub={`${t.code}, ${words(t.category)}`} actions={<><State value={t.status} /><Button busy={mark.isPending} onClick={() => mark.mutate(t.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED')}>{t.status === 'RESOLVED' ? 'Reopen' : 'Mark resolved'}</Button></>}>
      <div className="split">
        <Panel><div className="thread">{t.messages.map((m: any) => <div key={m.id} className={`bubble ${m.fromStaff ? 'me' : ''}`}>{m.body}<small>{when(m.createdAt)}</small></div>)}</div>
          <form style={{ marginTop: 18 }} className="stack" onSubmit={(e) => { e.preventDefault(); send.mutate() }}><Field label="Reply"><Textarea required maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></Field><div><Button kind="primary" type="submit" busy={send.isPending}>Send reply</Button></div></form></Panel>
        <Panel title="Customer"><Facts rows={[['Name', can('customers.read') ? <Link to={`/customers/${t.user.id}`}>{t.user.profile?.fullName ?? 'Open account'}</Link> : t.user.profile?.fullName], ['Phone', t.user.phone], ['Opened', when(t.createdAt)], ...(t.bookingId ? [['Booking', <Link to={`/bookings/${t.bookingId}`}>Open booking</Link>] as [string, React.ReactNode]] : [])]} /></Panel>
      </div>
    </Page>
  )}</Load>
}

// ───────────── Prescriptions ─────────────

const Review = ({ p, onClose }: { p: any; onClose: () => void }) => {
  const tests = useGet('/catalog/search?kind=TEST&limit=50&sort=name'), [find, setFind] = useState(''), [ids, setIds] = useState<string[]>([]), [note, setNote] = useState('')
  const go = useAct((status: string) => request('POST', `/admin/prescriptions/${p.id}/review`, { status, reviewNote: note, suggestedTestIds: status === 'REVIEWED' ? ids : [] }), { done: 'Customer has been told', then: onClose })
  return (
    <Dialog side title={`Prescription from ${p.user.profile?.fullName ?? p.user.phone}`} onClose={onClose}>
      <div className="stack">
        <Facts rows={[['File', p.fileName], ['For', p.member?.fullName ?? 'Not said'], ['Uploaded', when(p.createdAt)]]} />
        <div><Button onClick={() => void openLink(`/admin/prescriptions/${p.id}/link`)}>Open file</Button></div>
        <Field label="Tests written on it"><Input placeholder="Search tests" value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        <div className="picker"><div className="list">{tests.data?.items.filter((t: any) => ids.includes(t.id) || t.name.toLowerCase().includes(find.toLowerCase())).map((t: any) => <Check key={t.id} label={`${t.name}, ${formatMoney(t.discountedPrice)}`} checked={ids.includes(t.id)} onChange={(e) => setIds(e.target.checked ? [...ids, t.id] : ids.filter((x) => x !== t.id))} />)}</div></div>
        <Field label="Message to the customer"><Textarea required value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <div className="dialog-foot"><Button disabled={!note.trim()} busy={go.isPending} onClick={() => go.mutate('REJECTED')}>Ask for a clearer file</Button><Button kind="primary" disabled={!note.trim() || !ids.length} busy={go.isPending} onClick={() => go.mutate('REVIEWED')}>Send {ids.length} {ids.length === 1 ? 'test' : 'tests'}</Button></div>
    </Dialog>
  )
}
export const Prescriptions = () => {
  const f = useFilters(), [pick, setPick] = useState<any>(null), q = useGet(`/admin/prescriptions${qs({ status: f.get('status'), page: f.page })}`, { keep: true })
  return (
    <Page title="Prescriptions" sub="Read the file, pick the tests it lists, and reply.">
      <div className="toolbar"><Tabs label="Status" value={f.get('status')} onChange={(status) => f.set({ status })} items={[['', 'All'], ['UPLOADED', 'To review'], ['REVIEWED', 'Reviewed'], ['REJECTED', 'Rejected']]} /></div>
      <Load q={q}>{(d) => <>
        <Panel flush>{d.items.length === 0 ? <Empty title="No prescriptions here" /> : <Table label="Prescriptions" rows={d.items} onRow={setPick} cols={[{ head: 'Customer', cell: (p: any) => p.user.profile?.fullName ?? p.user.phone }, { head: 'File', cell: (p: any) => p.fileName }, { head: 'Uploaded', cell: (p: any) => when(p.createdAt) }, { head: 'Status', cell: (p: any) => <State value={p.status} /> }]} />}</Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
      {pick && <Review p={pick} onClose={() => setPick(null)} />}
    </Page>
  )
}
