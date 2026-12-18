import { DEMO_DATA_LABEL, FLAG_LABELS, ageFrom, flagFor, formatMoney, rangeText } from '@glocal-health/shared'
import { Plus, Trash2, Video } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { day, openLink, qs, request, today, useAct, useCan, useGet, when } from '../lib'
import { Ask, Badge, Button, Check, Dialog, Empty, Facts, Field, Input, Load, Page, Pager, Panel, SearchBox, State, Table, Tabs, Textarea, useFilters, words } from '../ui'

// ───────────── Laboratory reports ─────────────

export const Reports = () => {
  const f = useFilters(), nav = useNavigate()
  const q = useGet(`/admin/reports${qs({ q: f.get('q'), status: f.get('status'), page: f.page })}`, { keep: true })
  return (
    <Page title="Reports" sub="The laboratory enters results. A pathologist checks and signs them. Then the customer sees the report.">
      <div className="toolbar"><Tabs label="Status" value={f.get('status')} onChange={(status) => f.set({ status })} items={[['', 'All'], ['DRAFT', 'Waiting for results'], ['IN_REVIEW', 'To check and sign'], ['PUBLISHED', 'Published']]} /><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Report, booking or patient" /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Reports" rows={d.items} onRow={(r) => nav(`/reports/${r.id}`)} empty={{ title: 'No reports here' }} cols={[
          { head: 'Report', cell: (r) => <span className="code">{r.code}</span> }, { head: 'Patient', cell: (r) => <><div className="strong">{r.member.fullName}</div><div className="muted small-text">{r.title}</div></> },
          { head: 'Booking', hide: true, cell: (r) => <span className="code">{r.booking?.code ?? 'None'}</span> }, { head: 'Collected', cell: (r) => day(r.collectedAt) },
          { head: 'Status', cell: (r) => <span className="row"><State value={r.status} />{r.isDemo && <Badge tone="warning">Demo</Badge>}</span> },
        ]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
    </Page>
  )
}

export const Report = () => {
  const { id } = useParams()
  const q = useGet(`/admin/reports/${id}`)
  return <Load q={q}>{(r) => <ReportForm key={r.id + r.status} r={r} />}</Load>
}
const ReportForm = ({ r }: { r: any }) => {
  const can = useCan(), edit = r.status === 'DRAFT' && can('reports.manage'), check = r.status === 'IN_REVIEW' && can('reports.verify')
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(r.parameters.map((p: any) => [p.parameterId, p.value?.toString() ?? p.textValue ?? ''])))
  const [remarks, setRemarks] = useState(r.remarks ?? ''), [back, setBack] = useState(false), [urgent, setUrgent] = useState(false), [ask, setAsk] = useState(false), [dirty, setDirty] = useState(false)
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])
  const number = (s = '') => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : null)
  const body = () => ({ remarks: remarks || null, results: r.parameters.map((p: any) => { const s = vals[p.parameterId] ?? '', v = number(s); return { parameterId: p.parameterId, value: v, textValue: v === null && s.trim() ? s.trim() : null } }) })
  const save = useAct(() => request('PUT', `/admin/reports/${r.id}/results`, body()), { done: 'Draft saved', then: () => setDirty(false) })
  const submit = useAct(async () => { await request('PUT', `/admin/reports/${r.id}/results`, body()); await request('POST', `/admin/reports/${r.id}/submit`) }, { done: 'Sent to the pathologist', then: () => { setDirty(false); setAsk(false) } })
  const publish = useAct(() => request('POST', `/admin/reports/${r.id}/publish`, { urgent }), { done: 'Report signed and published. The customer has been told.', then: () => setAsk(false) })
  const giveBack = useAct((reason: string) => request('POST', `/admin/reports/${r.id}/return`, { reason }), { done: 'Sent back to the laboratory', then: () => setBack(false) })
  const filled = r.parameters.filter((p: any) => vals[p.parameterId]?.trim()).length
  const out = r.parameters.filter((p: any) => ['LOW', 'HIGH'].includes(flagFor(number(vals[p.parameterId]), p.refLow, p.refHigh)))
  const groups = [...new Set<string>(r.parameters.map((p: any) => p.group))]
  return (
    <Page title={r.title} sub={`${r.code}, ${r.member.fullName}, ${ageFrom(new Date(r.member.dateOfBirth), new Date(r.collectedAt))}, ${words(r.member.gender)}`} actions={<>
      <State value={r.status} />
      {r.status === 'PUBLISHED' && <Button onClick={() => void openLink(`/admin/reports/${r.id}/pdf-link`)}>Open PDF</Button>}
      {edit && <><Button busy={save.isPending} onClick={() => save.mutate()}>Save draft</Button><Button kind="primary" onClick={() => setAsk(true)}>Send for checking</Button></>}
      {check && <><Button onClick={() => setBack(true)}>Send back</Button><Button kind="primary" onClick={() => setAsk(true)}>Sign and publish</Button></>}
    </>}>
      {r.status === 'DRAFT' && r.reviewNote && <p className="demo-note">The pathologist sent this back: {r.reviewNote}</p>}
      {r.status === 'IN_REVIEW' && !check && <p className="muted">A pathologist is checking this report. It cannot be edited until they sign it or send it back.</p>}
      {r.isDemo && <p className="demo-note">{DEMO_DATA_LABEL}</p>}
      <div className="split">
        {r.parameters.length === 0 ? (
          <Panel title="Findings">{edit ? <Field label="What the scan shows"><Textarea rows={14} value={remarks} onChange={(e) => { setRemarks(e.target.value); setDirty(true) }} /></Field> : <p style={{ whiteSpace: 'pre-wrap' }}>{r.remarks}</p>}</Panel>
        ) : (
          <Panel title="Results" flush actions={edit && <span className="muted small-text">{filled} of {r.parameters.length} entered</span>}><div className="table-wrap"><table className="results">
            <thead><tr><th scope="col">Parameter</th><th scope="col" className="num">Result</th><th scope="col">Unit</th><th scope="col">Range</th><th scope="col">Flag</th></tr></thead>
            <tbody>{groups.map((g) => <Fragment key={g}><tr className="group"><td colSpan={5}>{g}</td></tr>{r.parameters.filter((p: any) => p.group === g).map((p: any) => {
              const flag = flagFor(number(vals[p.parameterId]), p.refLow, p.refHigh)
              return <tr key={p.id}><td>{p.name}</td><td className="num">{edit ? <Input aria-label={`${p.name} result`} inputMode="decimal" value={vals[p.parameterId] ?? ''} onChange={(e) => { setVals({ ...vals, [p.parameterId]: e.target.value }); setDirty(true) }} /> : <b>{p.value ?? p.textValue}</b>}</td><td className="muted">{p.unit}</td><td className="muted">{rangeText(p.refLow, p.refHigh)}</td><td className={`flag-${flag}`}>{vals[p.parameterId]?.trim() ? FLAG_LABELS[flag] : ''}</td></tr>
            })}</Fragment>)}</tbody>
          </table></div></Panel>
        )}
        <div className="stack">
          <Panel title="Details"><Facts rows={[['Booking', r.booking ? <Link to={`/bookings/${r.booking.id}`}>{r.booking.code}</Link> : 'None'], ['Laboratory', r.laboratory.name], ['Collected', when(r.collectedAt)], ['Published', r.publishedAt ? when(r.publishedAt) : 'Not yet'], ...(r.signedBy ? [['Signed by', r.signedBy] as [string, string]] : []), ...(r.urgent ? [['Marked', 'Urgent, call the customer'] as [string, string]] : [])]} /></Panel>
          {edit && r.parameters.length > 0 && <Panel title="Remarks"><Field label="Remarks for the customer"><Textarea value={remarks} onChange={(e) => { setRemarks(e.target.value); setDirty(true) }} /></Field></Panel>}
          {!edit && r.remarks && r.parameters.length > 0 && <Panel title="Remarks"><p style={{ whiteSpace: 'pre-wrap' }}>{r.remarks}</p></Panel>}
        </div>
      </div>
      {ask && edit && <Ask title="Send for checking?" text={`${out.length ? `${out.length} of ${r.parameters.length} results are outside the range. ` : ''}A pathologist checks the results and signs them. You cannot edit them in the meantime.`} confirm="Send for checking" busy={submit.isPending} onClose={() => setAsk(false)} onYes={() => submit.mutate()} />}
      {ask && check && <Dialog title="Sign and publish this report?" onClose={() => setAsk(false)}>
        <p className="lead">{out.length > 0 && `${out.length} of ${r.parameters.length} results are outside the range. `}Your name goes on the report as the signature. The customer sees it straight away, and it cannot be edited afterwards.</p>
        <Check label="A result needs quick attention. Ask operations to call the customer." checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
        <div className="dialog-foot"><Button onClick={() => setAsk(false)}>Go back</Button><Button kind="primary" busy={publish.isPending} onClick={() => publish.mutate()}>Sign and publish</Button></div>
      </Dialog>}
      {back && <Ask title="Send this report back?" text="The laboratory sees your note and can edit the results." reason="What should they check" confirm="Send back" busy={giveBack.isPending} onClose={() => setBack(false)} onYes={(v) => giveBack.mutate(v)} />}
    </Page>
  )
}

// ───────────── Appointments (office) ─────────────

export const Appointments = () => {
  const f = useFilters(), can = useCan()
  const q = useGet(`/admin/consultations${qs({ q: f.get('q'), status: f.get('status'), page: f.page })}`, { keep: true })
  const [pick, setPick] = useState<any>(null)
  const cancel = useAct((reason: string) => request('POST', `/admin/consultations/${pick.id}/cancel`, { reason }), { done: 'Appointment cancelled', then: () => setPick(null) })
  return (
    <Page title="Appointments" sub="Reasons and notes stay between the patient and the doctor.">
      <div className="toolbar"><Tabs label="Status" value={f.get('status')} onChange={(status) => f.set({ status })} items={[['', 'All'], ['SCHEDULED', 'Scheduled'], ['COMPLETED', 'Completed'], ['CANCELLED', 'Cancelled']]} /><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Code, doctor or patient" /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label="Appointments" rows={d.items} empty={{ title: 'No appointments here' }} cols={[
          { head: 'Code', cell: (c) => <span className="code">{c.code}</span> }, { head: 'Patient', cell: (c) => <><div className="strong">{c.member.fullName}</div><div className="muted small-text">{c.user.phone}</div></> }, { head: 'With', cell: (c) => c.doctor.name },
          { head: 'Time', cell: (c) => when(c.startAt) }, { head: 'Fee', num: true, hide: true, cell: (c) => formatMoney(c.fee) }, { head: 'Status', cell: (c) => <State value={c.status} /> },
          { head: 'Action', cell: (c) => can('consultations.manage') && ['SCHEDULED', 'PENDING_PAYMENT'].includes(c.status) ? <Button small onClick={() => setPick(c)}>Cancel</Button> : null },
        ]} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
      {pick && <Ask title="Cancel this appointment?" text={pick.paymentStatus === 'PAID' ? `${formatMoney(pick.fee)} will be refunded.` : undefined} reason="Reason for the patient" confirm="Cancel appointment" danger busy={cancel.isPending} onClose={() => setPick(null)} onYes={(r) => cancel.mutate(r)} />}
    </Page>
  )
}

// ───────────── Doctor workspace ─────────────

export const Workspace = () => {
  const f = useFilters(), nav = useNavigate(), scope = f.get('scope')
  const q = useGet<any[]>(`/doctor/consultations${qs({ scope })}`, { every: 60_000 })
  return (
    <Page title="My appointments">
      <div className="toolbar"><Tabs label="Period" value={scope} onChange={(scope) => f.set({ scope })} items={[['', 'Upcoming'], ['past', 'Past']]} /></div>
      <Load q={q}>{(rows) => <Panel flush><Table label="Appointments" rows={rows} onRow={(c) => nav(`/workspace/${c.id}`)} empty={{ title: scope ? 'No past appointments' : 'No upcoming appointments' }} cols={[
        { head: 'Time', cell: (c) => when(c.startAt) }, { head: 'Patient', cell: (c) => `${c.member.fullName}, ${ageFrom(new Date(c.member.dateOfBirth))}` }, { head: 'Reason', hide: true, cell: (c) => c.reason }, { head: 'Status', cell: (c) => <State value={c.status} /> },
      ]} /></Panel>}</Load>
    </Page>
  )
}

export const Visit = () => {
  const { id } = useParams()
  const q = useGet(`/doctor/consultations/${id}`), who = useGet('/doctor/me')
  return <Load q={q}>{(c) => <VisitPage key={c.id} c={c} dietitian={who.data?.kind === 'DIETITIAN'} />}</Load>
}
const VisitPage = ({ c, dietitian }: { c: any; dietitian: boolean }) => {
  const [notes, setNotes] = useState(c.doctorNotes ?? ''), [followUpOn, setFollow] = useState(c.followUpOn?.slice(0, 10) ?? ''), [absent, setAbsent] = useState(false)
  const join = useAct(() => request('POST', `/doctor/consultations/${c.id}/join`), { then: (r) => { window.open(r.url, '_blank', 'noopener') } })
  const done = useAct(() => request('POST', `/doctor/consultations/${c.id}/complete`, { doctorNotes: notes, followUpOn: followUpOn || null }), { done: 'Notes shared with the patient' })
  const missed = useAct(() => request('POST', `/doctor/consultations/${c.id}/no-show`), { done: 'Marked as a no-show', then: () => setAbsent(false) })
  const open = ['SCHEDULED', 'IN_PROGRESS'].includes(c.status)
  return (
    <Page title={c.member.fullName} sub={`${c.member.age}, ${words(c.member.gender)}. ${when(c.startAt)}`} actions={<><State value={c.status} />{open && <><Button onClick={() => setAbsent(true)}>Did not join</Button><Button kind="primary" busy={join.isPending} onClick={() => join.mutate()}><Video size={16} aria-hidden />Join video call</Button></>}</>}>
      <div className="split">
        <div className="stack">
          <Panel title="Notes for the patient"><form className="stack" onSubmit={(e) => { e.preventDefault(); done.mutate() }}>
            <Field label="Advice and next steps"><Textarea rows={8} required maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <Field label="Suggested follow-up"><Input type="date" min={today()} value={followUpOn} onChange={(e) => setFollow(e.target.value)} /></Field>
            <div><Button kind="primary" type="submit" busy={done.isPending}>{c.status === 'COMPLETED' ? 'Update notes' : 'Finish and share notes'}</Button></div>
          </form></Panel>
          {dietitian && <DietPlan id={c.id} plan={c.dietPlan} />}
          <Panel title="Shared reports">{!c.shareReports ? <p className="muted">The patient did not share reports for this appointment.</p> : c.reports.length === 0 ? <Empty title="No reports yet" /> : c.reports.map((r: any) => <details key={r.id}><summary className="item"><span className="strong">{r.title} {r.isDemo && <Badge tone="warning">Demo</Badge>}</span><span className="muted">{day(r.collectedAt)}, {r.parameters.filter((p: any) => ['LOW', 'HIGH'].includes(p.flag)).length} outside range</span></summary><div className="table-wrap"><table><tbody>{r.parameters.map((p: any) => <tr key={p.name}><td>{p.name}</td><td className="num"><b>{p.value ?? p.textValue}</b> {p.unit}</td><td className="muted">{rangeText(p.refLow, p.refHigh)}</td><td className={`flag-${p.flag}`}>{FLAG_LABELS[p.flag as 'LOW']}</td></tr>)}</tbody></table></div></details>)}</Panel>
        </div>
        <Panel title="Patient"><Facts rows={[['Reason', c.reason], ['Blood group', c.member.bloodGroup ?? 'Not given'], ['Height', c.member.heightCm ? `${c.member.heightCm} cm` : 'Not given'], ['Conditions', c.member.conditions.join(', ') || 'None given'], ['Allergies', c.member.allergies.join(', ') || 'None given']]} /></Panel>
      </div>
      {absent && <Ask title="Mark as a no-show?" confirm="Mark no-show" busy={missed.isPending} onClose={() => setAbsent(false)} onYes={() => missed.mutate()} />}
    </Page>
  )
}

const DietPlan = ({ id, plan }: { id: string; plan: any }) => {
  const [p, setP] = useState(() => ({ title: plan?.title ?? '', goal: plan?.goal ?? '', dailyCalories: plan?.dailyCalories ?? 1800, startDate: plan?.startDate?.slice(0, 10) ?? today(), endDate: plan?.endDate?.slice(0, 10) ?? '', guidelines: (plan?.guidelines ?? []).join('\n'), meals: (plan?.meals ?? [{ time: '8:00 AM', name: 'Breakfast', items: [], calories: 400 }]).map((m: any) => ({ ...m, items: m.items.join('\n') })) }))
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)
  const save = useAct(() => request('PUT', `/doctor/consultations/${id}/diet-plan`, { ...p, dailyCalories: Number(p.dailyCalories), guidelines: lines(p.guidelines), meals: p.meals.map((m: any) => ({ ...m, calories: Number(m.calories), items: lines(m.items) })) }), { done: 'Diet plan shared' })
  const set = (k: string) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value })
  const meal = (i: number, k: string, v: string) => setP({ ...p, meals: p.meals.map((m: any, j: number) => (i === j ? { ...m, [k]: v } : m)) })
  return (
    <Panel title="Diet plan"><form onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="form">
        <Field label="Title"><Input required minLength={3} value={p.title} onChange={set('title')} /></Field><Field label="Goal"><Input required value={p.goal} onChange={set('goal')} /></Field>
        <Field label="Starts"><Input type="date" required value={p.startDate} onChange={set('startDate')} /></Field><Field label="Ends"><Input type="date" required min={p.startDate} value={p.endDate} onChange={set('endDate')} /></Field>
        <Field label="Calories a day"><Input type="number" min={800} max={5000} required value={p.dailyCalories} onChange={set('dailyCalories')} /></Field>
      </div>
      <div className="stack" style={{ margin: '16px 0' }}>{p.meals.map((m: any, i: number) => (
        <fieldset key={i} className="picker"><legend className="strong">Meal {i + 1}</legend><div className="form">
          <Field label="Name"><Input required value={m.name} onChange={(e) => meal(i, 'name', e.target.value)} /></Field><Field label="Time"><Input required value={m.time} onChange={(e) => meal(i, 'time', e.target.value)} /></Field>
          <Field wide label="Food, one per line"><Textarea required rows={3} value={m.items} onChange={(e) => meal(i, 'items', e.target.value)} /></Field><Field label="Calories"><Input type="number" min={0} max={3000} required value={m.calories} onChange={(e) => meal(i, 'calories', e.target.value)} /></Field>
        </div>{p.meals.length > 1 && <div><Button small kind="quiet" onClick={() => setP({ ...p, meals: p.meals.filter((_: any, j: number) => j !== i) })}><Trash2 size={14} aria-hidden />Remove meal</Button></div>}</fieldset>
      ))}{p.meals.length < 10 && <div><Button small onClick={() => setP({ ...p, meals: [...p.meals, { time: '', name: '', items: '', calories: 300 }] })}><Plus size={14} aria-hidden />Add meal</Button></div>}</div>
      <Field label="General advice, one per line"><Textarea value={p.guidelines} onChange={set('guidelines')} /></Field>
      <div style={{ marginTop: 14 }}><Button kind="primary" type="submit" busy={save.isPending}>Share diet plan</Button></div>
    </form></Panel>
  )
}
