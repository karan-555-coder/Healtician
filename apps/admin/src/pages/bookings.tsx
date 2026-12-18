import { BOOKING_STATUSES, BOOKING_STATUS_LABELS, COLD_BOX, CUSTOMER_CANCELLABLE, RESCHEDULABLE, ageFrom, coldBoxOk, formatMoney, nextStatuses, type BookingStatus } from '@glocal-health/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { qs, request, time, today, useAct, useCan, useGet, useLive, when, openLink } from '../lib'
import { Ask, Badge, BookingBadge, Button, Dialog, Empty, Facts, Field, Input, Load, Page, Pager, Panel, SearchBox, Select, State, Table, useFilters, words } from '../ui'

export const Bookings = () => {
  const f = useFilters(), nav = useNavigate(), qc = useQueryClient()
  const path = `/admin/bookings${qs({ q: f.get('q'), status: f.get('status'), type: f.get('type'), todo: f.get('todo'), date: f.get('date'), page: f.page })}`
  const q = useGet(path, { keep: true })
  useLive((e) => { if (e.startsWith('booking:')) void qc.invalidateQueries({ queryKey: [path] }) })
  return (
    <Page title="Bookings" sub="New bookings and status changes appear here as they happen.">
      <div className="toolbar">
        <SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Code, name or phone" />
        <Select aria-label="Status" blank="All statuses" value={f.get('status')} onChange={(e) => f.set({ status: e.target.value, todo: '' })} options={BOOKING_STATUSES.map((s) => [s, BOOKING_STATUS_LABELS[s]])} />
        <Select aria-label="Type" blank="Home and centre" value={f.get('type')} onChange={(e) => f.set({ type: e.target.value })} options={[['HOME_COLLECTION', 'Home collection'], ['CENTRE_VISIT', 'Centre visit']]} />
        <Select aria-label="Needs attention" blank="Everything" value={f.get('todo')} onChange={(e) => f.set({ todo: e.target.value, status: '' })} options={[['late', 'Report is late'], ['print', 'Printed copy to post']]} />
        <Input aria-label="Visit date" type="date" value={f.get('date')} onChange={(e) => f.set({ date: e.target.value })} />
        <Button kind="quiet" onClick={() => f.set({ date: today() })}>Today</Button>
      </div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Bookings" rows={d.items} onRow={(b) => nav(`/bookings/${b.id}`)} empty={{ title: 'No bookings match', text: 'Try a wider date or clear a filter.' }} cols={[
          { head: 'Code', cell: (b) => <span className="code">{b.code}</span> },
          { head: 'Customer', cell: (b) => <><div className="strong">{b.customer}</div><div className="muted small-text">{b.items[0]?.name}{b.items.length > 1 && ` and ${b.items.length - 1} more`}</div></> },
          { head: 'Visit', cell: (b) => when(b.scheduledStart) },
          { head: 'Collector', hide: true, cell: (b) => b.collector ?? (b.type === 'CENTRE_VISIT' ? <span className="muted">Centre visit</span> : <span className="muted">Not assigned</span>) },
          { head: 'Status', cell: (b) => <BookingBadge status={b.status} /> },
          { head: 'Total', num: true, cell: (b) => <>{formatMoney(b.total)}<div className="muted small-text">{b.paymentStatus === 'PAID' ? 'Paid' : b.paymentMethod === 'CASH' ? 'Cash due' : words(b.paymentStatus)}</div></> },
        ]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
    </Page>
  )
}

const Assign = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const q = useGet<any[]>(`/admin/bookings/${id}/collectors`)
  const go = useAct((collectorId: string) => request('POST', `/admin/bookings/${id}/assign`, { collectorId }), { done: 'Collector assigned', then: onClose })
  const [text, setText] = useState(''), [all, setAll] = useState(false)
  const pick = (rows: any[]) => rows.filter((c) => (text ? [c.name, c.phone, c.areas, ...c.pincodes].join(' ').toLowerCase().includes(text.toLowerCase()) : all || c.covers !== 'OTHER' || c.current))
  return (
    <Dialog title="Choose a collector" onClose={onClose}>
      <Load q={q} rows={3}>{(rows) => rows.length === 0 ? <Empty title="No collectors at this laboratory" /> : <div>
        {rows.length > 8 && <SearchBox value={text} onChange={setText} placeholder="Name, phone, pincode or district" />}
        {pick(rows).length === 0 && <Empty title={text ? 'No collectors match' : 'Nobody covers this pincode'} />}
        {pick(rows).map((c) => (
        <button type="button" key={c.id} className="item pick" disabled={go.isPending || c.current} onClick={() => go.mutate(c.id)}>
          <span><span className="strong">{c.name}</span><br /><span className="muted small-text">{c.pincodes.length ? `${c.pincodes.slice(0, 3).join(', ')} ${c.areas}` : 'Whole laboratory'}. {c.phone}, {c.jobsThatDay} {c.jobsThatDay === 1 ? 'job' : 'jobs'} that day</span></span>
          <span className="row">{c.covers === 'PINCODE' && <Badge tone="success">This pincode</Badge>}{c.current && <Badge tone="info">On this booking</Badge>}{c.clash && <Badge tone="warning">Busy at this time</Badge>}<Badge tone={c.online ? 'success' : 'neutral'}>{c.online ? 'On duty' : 'Off duty'}</Badge></span>
        </button>
      ))}
        {!text && !all && rows.some((c) => c.covers === 'OTHER') && <Button small onClick={() => setAll(true)}>Show collectors from other areas</Button>}
      </div>}</Load>
    </Dialog>
  )
}
const Reschedule = ({ b, onClose }: { b: any; onClose: () => void }) => {
  const [date, setDate] = useState(today()), [slotId, setSlot] = useState('')
  const q = useGet<any[]>(`/catalog/slots?laboratoryId=${b.laboratory.id}&date=${date}`)
  const go = useAct(() => request('POST', `/admin/bookings/${b.id}/reschedule`, { slotId }), { done: 'New time saved', then: onClose })
  return (
    <Dialog title="Change the visit time" onClose={onClose}>
      <div className="form">
        <Field label="Day"><Input type="date" min={today()} value={date} onChange={(e) => { setDate(e.target.value); setSlot('') }} /></Field>
        <Field label="Time"><Select blank={q.data?.some((s) => s.available) ? 'Choose a time' : 'No free time that day'} value={slotId} onChange={(e) => setSlot(e.target.value)} options={(q.data ?? []).filter((s) => s.available).map((s) => [s.id, `${time(s.startAt)} to ${time(s.endAt)}`])} /></Field>
      </div>
      <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind="primary" disabled={!slotId} busy={go.isPending} onClick={() => go.mutate()}>Save new time</Button></div>
    </Dialog>
  )
}

const Receive = ({ b, onClose }: { b: any; onClose: () => void }) => {
  const [temp, setTemp] = useState(''), [note, setNote] = useState('')
  const t = temp.trim() === '' ? NaN : Number(temp), warm = Number.isFinite(t) && !coldBoxOk(t)
  const go = useAct(() => request('POST', `/admin/bookings/${b.id}/receive`, { boxTempC: t, note: note.trim() || undefined }), { done: 'Samples received', then: onClose })
  return (
    <Dialog title="Receive samples" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); go.mutate() }}>
        {b.boxId && <p className="lead">Box <span className="code">{b.boxId}</span> left the customer at {b.boxTempCollected} °C.</p>}
        <div className="form">
          <Field label="Box temperature now (°C)" hint={`Safe range: ${COLD_BOX.min} to ${COLD_BOX.max} °C`}><Input autoFocus required inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} /></Field>
          {warm && <Field wide label="The box is outside the safe range. What did you decide?" hint="You can reject single samples after this step."><Input required minLength={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        </div>
        <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind="primary" type="submit" disabled={!Number.isFinite(t)} busy={go.isPending}>Receive samples</Button></div>
      </form>
    </Dialog>
  )
}

export const Booking = () => {
  const { id } = useParams(), can = useCan(), qc = useQueryClient()
  const q = useGet(`/admin/bookings/${id}`)
  const [open, setOpen] = useState<null | 'assign' | 'time' | 'cancel' | 'receive' | 'print' | { sample: string }>(null)
  useLive((e, d) => { if (e === 'booking:status' && d.bookingId === id) void qc.invalidateQueries({ queryKey: [`/admin/bookings/${id}`] }) })
  const close = () => setOpen(null)
  const step = useAct((s: string) => request('POST', `/admin/bookings/${id}/${s}`), { done: 'Booking updated' })
  const newCode = useAct(() => request('POST', `/admin/bookings/${id}/visit-code`), { done: 'New visit code sent to the customer' })
  const cancel = useAct((reason: string) => request('POST', `/admin/bookings/${id}/cancel`, { reason }), { done: 'Booking cancelled', then: close })
  const sent = useAct((tracking: string) => request('POST', `/admin/bookings/${id}/print-sent`, { tracking }), { done: 'Marked as posted. The customer has been told.', then: close })
  const reject = useAct((v: { id: string; reason: string }) => request('POST', `/admin/samples/${v.id}/reject`, { reason: v.reason }), { done: 'Customer asked for a fresh sample', then: close })
  return (
    <Load q={q}>{(b) => {
      const status = b.status as BookingStatus, next = nextStatuses(b.type, status)
      const manage = can('bookings.manage'), floor = can('samples.manage')
      return (
        <Page title={b.code} sub={`${b.type === 'HOME_COLLECTION' ? 'Home collection' : 'Centre visit'}, ${when(b.scheduledStart)} to ${time(b.scheduledEnd)}`} actions={<>
          <BookingBadge status={status} />
          {manage && b.visitCodeLocked && <Button kind="primary" busy={newCode.isPending} onClick={() => newCode.mutate()}>Send new visit code</Button>}
          {manage && b.type === 'HOME_COLLECTION' && ['CONFIRMED', 'COLLECTOR_ASSIGNED'].includes(status) && <Button kind={b.collector ? 'plain' : 'primary'} onClick={() => setOpen('assign')}>{b.collector ? 'Change collector' : 'Assign collector'}</Button>}
          {floor && next.includes('SAMPLE_RECEIVED') && <Button kind="primary" onClick={() => setOpen('receive')}>Receive samples</Button>}
          {manage && status === 'REPORT_READY' && b.printFee > 0 && !b.printSentAt && <Button kind="primary" onClick={() => setOpen('print')}>Printed copy posted</Button>}
          {(floor || manage) && next.includes('CHECKED_IN') && <Button kind="primary" busy={step.isPending} onClick={() => step.mutate('check-in')}>{b.paymentMethod === 'CASH' && b.paymentStatus !== 'PAID' ? `Take ${formatMoney(b.total)} and check in` : 'Check in'}</Button>}
          {floor && next.includes('TESTING') && <Button kind="primary" busy={step.isPending} onClick={() => step.mutate('start-testing')}>Start testing</Button>}
          {manage && RESCHEDULABLE.includes(status) && <Button onClick={() => setOpen('time')}>Change time</Button>}
          {manage && (CUSTOMER_CANCELLABLE.includes(status) || next.includes('CANCELLED')) && <Button kind="quiet" onClick={() => setOpen('cancel')}>Cancel booking</Button>}
        </>}>
          <div className="split">
            <div className="stack">
              <Panel title="Ordered">
                {b.items.map((i: any) => <div className="item" key={i.id}><div><div className="strong">{i.name}</div><div className="muted small-text">{i.member.fullName}, {ageFrom(new Date(i.member.dateOfBirth))}, {words(i.member.gender)}</div></div>{i.cancelledAt ? <Badge>Taken off</Badge> : <span className="num">{formatMoney(i.price)}</span>}</div>)}
                <div style={{ marginTop: 14 }}><Facts rows={[['Full price', formatMoney(b.subtotal)], ...([['Savings', -b.itemDiscount], [`Coupon${b.coupon ? ` ${b.coupon.code}` : ''}`, -b.couponDiscount], ['Plan discount', -b.planDiscount], ['Collection fee', b.collectionFee], ['Printed copy', b.printFee], ['Tax', b.tax]] as [string, number][]).filter(([, n]) => n).map(([l, n]) => [l, `${n < 0 ? '-' : ''}${formatMoney(Math.abs(n))}`] as [string, string]), ['Total', <b>{formatMoney(b.total)}</b>]]} /></div>
              </Panel>
              {b.samples.length > 0 && <Panel title="Samples" flush><Table label="Samples" rows={b.samples} cols={[
                { head: 'Type', cell: (s: any) => <>{s.sampleType}{s.rejectionReason && <div className="small-text" style={{ color: 'var(--bad)' }}>Rejected: {s.rejectionReason}</div>}</> },
                { head: 'Barcode', cell: (s: any) => s.barcode ? <span className="code">{s.barcode}</span> : <span className="muted">Not collected</span> },
                { head: 'Status', cell: (s: any) => <Badge tone={s.status === 'PENDING' ? 'warning' : s.status === 'REJECTED' ? 'danger' : 'info'}>{words(s.status)}</Badge> },
                ...(!floor ? [] : [{ head: 'Action', cell: (s: any) => s.status === 'RECEIVED' && status === 'SAMPLE_RECEIVED' ? <Button small onClick={() => setOpen({ sample: s.id })}>Reject</Button> : null }]),
              ]} /></Panel>}
              {b.reports.length > 0 && <Panel title="Reports">{b.reports.map((r: any) => <div className="item" key={r.id}><span>{can('reports.read') ? <Link to={`/reports/${r.id}`}>{r.title}</Link> : r.title} <span className="code muted">{r.code}</span></span><State value={r.status} /></div>)}</Panel>}
              <Panel title="Payments">{b.payments.length === 0 ? <p className="muted">{b.paymentMethod === 'CASH' ? 'Cash is collected at the visit.' : 'No payment yet.'}</p> : b.payments.map((p: any) => <div className="item" key={p.id}><div><span className="strong">{formatMoney(p.amount)}</span> by {words(p.provider).toLowerCase()}<div className="muted small-text">{when(p.paidAt ?? p.createdAt)}{p.refundedAmount > 0 && `, ${formatMoney(p.refundedAmount)} refunded`}</div></div><State value={p.status} /></div>)}</Panel>
            </div>
            <div className="stack">
              <Panel title="Customer"><Facts rows={[['Name', can('customers.read') ? <Link to={`/customers/${b.user.id}`}>{b.user.profile?.fullName}</Link> : b.user.profile?.fullName], ['Phone', b.user.phone ?? 'None'], ...(b.addressSnapshot ? [['Address', [b.addressSnapshot.line1, b.addressSnapshot.line2, b.addressSnapshot.landmark, b.addressSnapshot.city, b.addressSnapshot.pincode].filter(Boolean).join(', ')] as [string, string]] : []), ...(b.notes ? [['Note', b.notes] as [string, string]] : []), ...(b.prescription && can('support.manage') ? [['Prescription', <Button small onClick={() => void openLink(`/admin/prescriptions/${b.prescription.id}/link`)}>Open file</Button>] as [string, React.ReactNode]] : [])]} /></Panel>
              <Panel title={b.type === 'HOME_COLLECTION' ? 'Laboratory and collector' : 'Centre'}><Facts rows={[['Name', b.laboratory.name], ...(b.type === 'HOME_COLLECTION' ? [['Collector', b.collector ? `${b.collector.name}, ${b.collector.phone}` : 'Not assigned'] as [string, string]] : [])]} /></Panel>
              {(b.reportDueAt || b.boxId || b.printFee > 0) && status !== 'CANCELLED' && <Panel title="Samples and report"><Facts rows={[
                ...(b.reportDueAt && status !== 'REPORT_READY' ? [['Report promised by', when(b.reportDueAt)] as [string, string]] : []),
                ...(b.boxId ? [['Cold box', b.boxId] as [string, string], ['At pickup', `${b.boxTempCollected} °C${coldBoxOk(b.boxTempCollected) ? '' : ', outside range'}`] as [string, string]] : []),
                ...(b.boxTempReceived != null ? [['At the laboratory', `${b.boxTempReceived} °C${coldBoxOk(b.boxTempReceived) ? '' : ', outside range'}`] as [string, string]] : []),
                ...(b.boxNote ? [['Decision', b.boxNote] as [string, string]] : []),
                ...(b.printFee > 0 ? [['Printed copy', b.printSentAt ? `Posted ${when(b.printSentAt)}, ${b.printTracking}` : 'To be posted'] as [string, string]] : []),
              ]} /></Panel>}
              <Panel title="History"><ol className="timeline">{b.history.map((h: any) => <li key={h.id}><div className="strong">{BOOKING_STATUS_LABELS[h.status as BookingStatus]}</div><div className="muted small-text">{when(h.createdAt)}{h.note && `. ${h.note}`}</div></li>)}</ol></Panel>
            </div>
          </div>
          {open === 'assign' && <Assign id={b.id} onClose={close} />}
          {open === 'receive' && <Receive b={b} onClose={close} />}
          {open === 'print' && <Ask title="Was the printed copy posted?" text="The customer gets the tracking number." reason="Tracking number" confirm="Mark as posted" busy={sent.isPending} onClose={close} onYes={(t) => sent.mutate(t)} />}
          {open === 'time' && <Reschedule b={b} onClose={close} />}
          {open === 'cancel' && <Ask title="Cancel this booking?" text={b.paymentStatus === 'PAID' ? `${formatMoney(b.total)} will be refunded to the customer.` : 'The customer will be told, and the time slot is freed.'} reason="Reason for the customer" confirm="Cancel booking" danger busy={cancel.isPending} onClose={close} onYes={(r) => cancel.mutate(r)} />}
          {open && typeof open === 'object' && <Ask title="Reject this sample?" text="The customer is asked to give a new sample at no charge." reason="What is wrong with it" confirm="Reject sample" danger busy={reject.isPending} onClose={close} onYes={(reason) => reject.mutate({ id: open.sample, reason })} />}
        </Page>
      )
    }}</Load>
  )
}
