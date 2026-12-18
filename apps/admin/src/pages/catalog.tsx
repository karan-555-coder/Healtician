import { adminRefinements, adminSchemas, discountPercent, formatMoney, type AdminResource } from '@glocal-health/shared'
import { Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Controller, useForm, type Control } from 'react-hook-form'
import { day, fromLocal, qs, request, time, toLocal, today, useAct, useGet } from '../lib'
import { Ask, Badge, Button, Check, Dialog, Field, Input, Load, Page, Pager, Panel, SearchBox, Select, State, Table, Textarea, useFilters, type Col } from '../ui'

/** Each catalogue screen is described by data; one list and one form render them all. */
type Kind = 'text' | 'long' | 'body' | 'int' | 'number' | 'money' | 'bool' | 'choice' | 'ref' | 'list' | 'lines' | 'when' | 'color' | 'parameters' | 'ranges' | 'hours' | 'discount'
interface F { name: string; label: string; kind?: Kind; options?: [string, string][]; from?: AdminResource; filter?: string; hint?: string; optional?: boolean; wide?: boolean; start?: unknown }
interface Screen { one: string; many: string; sub?: string; fields: F[]; cols: Col<any>[]; label: (r: any) => string; extra?: (r: any) => ReactNode }

const active: Col<any> = { head: 'Status', cell: (r) => (r.active ? <Badge tone="success">Live</Badge> : <Badge>Hidden</Badge>) }
const price: Col<any> = { head: 'Price', num: true, cell: (r) => <>{formatMoney(r.discountedPrice)}<div className="muted small-text">{discountPercent(r.price, r.discountedPrice)}% off</div></> }
const slug: F = { name: 'slug', label: 'Web name', hint: 'Lowercase with dashes. Changing it breaks old links.' }
const live: F = { name: 'active', label: 'Show in the app', kind: 'bool', start: true }
const themes: F = { name: 'theme', label: 'Colour', kind: 'choice', options: [['teal', 'Teal'], ['coral', 'Coral'], ['indigo', 'Indigo'], ['amber', 'Amber']] }
const icon: F = { name: 'icon', label: 'Icon', hint: 'A Material Community Icons name.' }
const prep: F[] = [
  { name: 'price', label: 'Full price (₹)', kind: 'money' }, { name: 'discountedPrice', label: 'Selling price (₹)', kind: 'money' }, { name: 'sampleType', label: 'Samples', hint: 'Separate several with commas, such as Blood (serum), Urine.' },
  { name: 'fastingHours', label: 'Fasting hours', kind: 'int', start: 0 }, { name: 'turnaroundHours', label: 'Report ready in (hours)', kind: 'int', start: 24 }, { name: 'preparation', label: 'How to prepare', kind: 'long' },
]
const SCREENS: Record<AdminResource, Screen> = {
  categories: { one: 'category', many: 'Categories', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, slug, { name: 'kind', label: 'Type', kind: 'choice', options: [['PATHOLOGY', 'Lab tests'], ['RADIOLOGY', 'Scans']] }, icon, { name: 'color', label: 'Colour', kind: 'color', start: '#0B7A75' }, { name: 'sortOrder', label: 'Position', kind: 'int', start: 0 }, { name: 'description', label: 'Description', kind: 'long', optional: true }, live], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Type', cell: (r) => (r.kind === 'RADIOLOGY' ? 'Scans' : 'Lab tests') }, { head: 'Position', num: true, cell: (r) => r.sortOrder }, active] },
  tests: { one: 'test', many: 'Tests and scans', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, slug, { name: 'categoryId', label: 'Category', kind: 'ref', from: 'categories' }, { name: 'modality', label: 'Scan type', kind: 'choice', optional: true, options: [['XRAY', 'X-ray'], ['MRI', 'MRI'], ['CT', 'CT'], ['ULTRASOUND', 'Ultrasound']], hint: 'Leave empty for a lab test.' }, { name: 'description', label: 'Description', kind: 'long' }, { name: 'aliases', label: 'Other names people search for', kind: 'list', hint: 'Separate with commas.' }, ...prep, { name: 'parameterIds', label: 'Values measured', kind: 'parameters' }, { name: 'requiresPrescription', label: 'Needs a prescription', kind: 'bool', start: false }, { name: 'popular', label: 'Show as popular', kind: 'bool', start: false }, live], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Category', hide: true, cell: (r) => r.category.name }, { head: 'Values', num: true, hide: true, cell: (r) => r.parameterIds.length }, price, active] },
  packages: { one: 'package', many: 'Packages', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, slug, { name: 'tagline', label: 'Short line', optional: true }, { name: 'categoryId', label: 'Category', kind: 'ref', from: 'categories', filter: '&kind=PATHOLOGY' }, { name: 'description', label: 'Description', kind: 'long' }, { name: 'idealFor', label: 'Suits' }, { name: 'badge', label: 'Label', optional: true, hint: 'For example, Bestseller.' }, ...prep, { name: 'parameterIds', label: 'Values measured', kind: 'parameters' }, { name: 'popular', label: 'Show as popular', kind: 'bool', start: false }, live], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Suits', hide: true, cell: (r) => r.idealFor }, { head: 'Values', num: true, cell: (r) => r.parameterIds.length }, price, active] },
  parameters: { one: 'parameter', many: 'Parameters', sub: 'Ranges are copied onto a report when testing starts, so changes never alter old reports.', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, { name: 'code', label: 'Code' }, { name: 'group', label: 'Group' }, { name: 'unit', label: 'Unit', optional: true }, { name: 'decimals', label: 'Decimals', kind: 'int', start: 1 }, { name: 'description', label: 'Plain explanation', kind: 'long', optional: true }, { name: 'ranges', label: 'Reference ranges', kind: 'ranges' }], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Code', cell: (r) => <span className="code">{r.code}</span> }, { head: 'Group', cell: (r) => r.group }, { head: 'Unit', hide: true, cell: (r) => r.unit }, { head: 'Ranges', num: true, cell: (r) => r.ranges.length || <Badge tone="warning">None</Badge> }] },
  laboratories: { one: 'laboratory', many: 'Laboratories', label: (r) => r.name, fields: [{ name: 'name', label: 'Name', wide: true }, { name: 'kind', label: 'Type', kind: 'choice', options: [['LAB', 'Laboratory'], ['IMAGING', 'Scan centre']] }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', wide: true }, { name: 'city', label: 'City' }, { name: 'pincode', label: 'Pincode' }, { name: 'lat', label: 'Latitude', kind: 'number' }, { name: 'lng', label: 'Longitude', kind: 'number' }, { name: 'openingHours', label: 'Opening hours', start: '7 AM to 9 PM' }, { name: 'accreditation', label: 'Accreditation', optional: true, hint: 'Only what you can prove with a certificate.' }, { name: 'pincodes', label: 'Pincodes served at home', kind: 'list', hint: 'A pincode belongs to one lab. Adding it here moves it.' }, { ...live, label: 'Open for bookings' }], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Type', cell: (r) => (r.kind === 'LAB' ? 'Laboratory' : 'Scan centre') }, { head: 'City', cell: (r) => r.city }, { head: 'Pincodes', num: true, hide: true, cell: (r) => r.pincodes.length }, active], extra: (r) => <LabExtras lab={r} /> },
  coupons: { one: 'coupon', many: 'Coupons', label: (r) => r.code, fields: [{ name: 'code', label: 'Code', hint: 'Capital letters and numbers, 3 to 24.' }, { name: 'title', label: 'Title' }, { name: 'description', label: 'Description', kind: 'long', optional: true }, { name: 'type', label: 'Discount', kind: 'choice', options: [['PERCENT', 'Percent'], ['FLAT', 'Fixed amount']] }, { name: 'value', label: 'Value', kind: 'discount', hint: 'In percent, or in rupees for a fixed amount.' }, { name: 'maxDiscount', label: 'Most it can take off (₹)', kind: 'money', optional: true }, { name: 'minOrder', label: 'Smallest order (₹)', kind: 'money', start: 0 }, { name: 'startsAt', label: 'Starts', kind: 'when' }, { name: 'endsAt', label: 'Ends', kind: 'when' }, { name: 'usageLimit', label: 'Total uses', kind: 'int', optional: true, hint: 'Empty means no limit.' }, { name: 'perUserLimit', label: 'Uses per person', kind: 'int', start: 1 }, { name: 'firstBookingOnly', label: 'First booking only', kind: 'bool', start: false }, { name: 'subscriberOnly', label: 'Plan members only', kind: 'bool', start: false }, { name: 'listed', label: 'Show in the offers list', kind: 'bool', start: true }, { ...live, label: 'Can be used' }], cols: [{ head: 'Code', cell: (r) => <span className="code">{r.code}</span> }, { head: 'Title', cell: (r) => r.title }, { head: 'Discount', cell: (r) => (r.type === 'PERCENT' ? `${r.value}%` : formatMoney(r.value)) }, { head: 'Used', num: true, hide: true, cell: (r) => r.usedCount ?? 0 }, { head: 'Ends', hide: true, cell: (r) => day(r.endsAt) }, active] },
  offers: { one: 'offer', many: 'Offers', sub: 'Banners at the top of the home screen.', label: (r) => r.title, fields: [{ name: 'title', label: 'Title', wide: true }, { name: 'subtitle', label: 'Second line', wide: true }, { name: 'ctaLabel', label: 'Button' }, { name: 'link', label: 'Opens', hint: 'A page in the app, such as /packages.' }, { name: 'couponCode', label: 'Coupon', optional: true }, themes, { name: 'sortOrder', label: 'Position', kind: 'int', start: 0 }, { name: 'startsAt', label: 'Starts', kind: 'when' }, { name: 'endsAt', label: 'Ends', kind: 'when' }, live], cols: [{ head: 'Title', cell: (r) => r.title }, { head: 'Opens', hide: true, cell: (r) => <span className="code">{r.link}</span> }, { head: 'Ends', cell: (r) => day(r.endsAt) }, active] },
  plans: { one: 'plan', many: 'Plans', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, slug, { name: 'description', label: 'Description', kind: 'long' }, { name: 'price', label: 'Price (₹)', kind: 'money' }, { name: 'months', label: 'Months', kind: 'int', start: 12 }, { name: 'discountPercent', label: 'Discount on tests (%)', kind: 'int', start: 10 }, { name: 'benefits', label: 'Benefits, one per line', kind: 'lines' }, { ...live, label: 'On sale' }], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Months', num: true, cell: (r) => r.months }, { head: 'Discount', num: true, cell: (r) => `${r.discountPercent}%` }, { head: 'Price', num: true, cell: (r) => formatMoney(r.price) }, active] },
  articles: { one: 'article', many: 'Articles', label: (r) => r.title, fields: [{ name: 'title', label: 'Title', wide: true }, slug, { name: 'categoryId', label: 'Topic', kind: 'ref', from: 'articleCategories' }, { name: 'summary', label: 'Summary', kind: 'long' }, { name: 'body', label: 'Article', kind: 'body', hint: 'Start a heading with ## and a list item with a dash. Leave an empty line between paragraphs.' }, { name: 'author', label: 'Author' }, { name: 'readMinutes', label: 'Minutes to read', kind: 'int', start: 3 }, themes, icon, { name: 'status', label: 'Status', kind: 'choice', options: [['DRAFT', 'Draft'], ['PUBLISHED', 'Published'], ['ARCHIVED', 'Archived']] }], cols: [{ head: 'Title', cell: (r) => r.title }, { head: 'Topic', hide: true, cell: (r) => r.category.name }, { head: 'Published', cell: (r) => (r.publishedAt ? day(r.publishedAt) : 'Not yet') }, { head: 'Status', cell: (r) => <State value={r.status} /> }] },
  articleCategories: { one: 'topic', many: 'Article topics', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, slug], cols: [{ head: 'Name', cell: (r) => r.name }, { head: 'Web name', cell: (r) => <span className="code">{r.slug}</span> }] },
  doctors: { one: 'doctor', many: 'Doctors and dietitians', label: (r) => r.name, fields: [{ name: 'name', label: 'Name' }, { name: 'kind', label: 'Type', kind: 'choice', options: [['DOCTOR', 'Doctor'], ['DIETITIAN', 'Dietitian']] }, { name: 'specialization', label: 'Speciality' }, { name: 'qualification', label: 'Qualification' }, { name: 'registrationNo', label: 'Registration number', hint: 'Check it with the medical council before going live.' }, { name: 'experienceYears', label: 'Years of experience', kind: 'int', start: 0 }, { name: 'languages', label: 'Languages', kind: 'list' }, { name: 'fee', label: 'Fee (₹)', kind: 'money' }, { name: 'bio', label: 'About', kind: 'long' }, { name: 'availability', label: 'Weekly hours', kind: 'hours' }, { ...live, label: 'Taking appointments' }], cols: [{ head: 'Name', cell: (r) => <>{r.name} {r.isDemo && <Badge tone="warning">Demo</Badge>}</> }, { head: 'Speciality', cell: (r) => r.specialization }, { head: 'Fee', num: true, cell: (r) => formatMoney(r.fee) }, active] },
}

// ───────────── Form values ─────────────

const splitList = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)
const toForm = (f: F, v: any, row?: any) => {
  if (v === undefined) v = f.start ?? (f.kind === 'choice' && !f.optional ? f.options![0]![0] : ['parameters', 'ranges', 'hours', 'list', 'lines'].includes(f.kind!) ? [] : undefined)
  switch (f.kind) {
    case 'money': return v == null ? '' : String(v / 100)
    case 'discount': return v == null ? '' : String(row?.type === 'FLAT' ? v / 100 : v)
    case 'list': return v.join(', ')
    case 'lines': return v.join('\n')
    case 'when': return toLocal(v)
    case 'bool': return !!v
    case 'parameters': case 'ranges': case 'hours': return v
    default: return v == null ? '' : String(v)
  }
}
const num = (s: string) => (s === '' ? undefined : Number(s))
const fromForm = (f: F, v: any, all: any) => {
  switch (f.kind) {
    case 'money': return v === '' ? (f.optional ? null : undefined) : Math.round(Number(v) * 100)
    case 'int': case 'number': return v === '' && f.optional ? null : num(v)
    case 'discount': return v === '' ? undefined : all.type === 'FLAT' ? Math.round(Number(v) * 100) : Number(v)
    case 'list': return splitList(v)
    case 'lines': return v.split('\n').map((x: string) => x.trim()).filter(Boolean)
    case 'when': return v ? fromLocal(v) : undefined
    case 'bool': case 'parameters': return v
    case 'ranges': return v.map((r: any) => ({ gender: r.gender || null, ageMin: Number(r.ageMin), ageMax: Number(r.ageMax), low: r.low === '' || r.low == null ? null : Number(r.low), high: r.high === '' || r.high == null ? null : Number(r.high) }))
    case 'hours': return v.map((h: any) => ({ weekday: Number(h.weekday), startMinute: Number(h.startMinute), endMinute: Number(h.endMinute), slotMinutes: Number(h.slotMinutes) }))
    default: return v === '' && (f.name === 'badge' || f.name === 'modality' || f.name === 'couponCode' || f.name === 'accreditation') ? null : v
  }
}

// ───────────── Special fields ─────────────

const Parameters = ({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) => {
  const q = useGet('/admin/catalog/parameters?limit=500'), [find, setFind] = useState('')
  const rows = (q.data?.items ?? []).filter((p: any) => `${p.name} ${p.group} ${p.code}`.toLowerCase().includes(find.toLowerCase()))
  return <div className="picker"><div className="row between"><Input aria-label="Search parameters" style={{ width: 220 }} placeholder="Search" value={find} onChange={(e) => setFind(e.target.value)} /><span className="muted">{value.length} chosen</span></div><div className="list">{rows.map((p: any) => <Check key={p.id} label={<>{p.name} <span className="muted">{p.group}</span></>} checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />)}</div></div>
}
const Remove = ({ onClick }: { onClick: () => void }) => <Button small kind="quiet" aria-label="Remove row" onClick={onClick}><Trash2 size={15} /></Button>
const useRows = (value: any[], onChange: (v: any[]) => void) => ({ put: (i: number, k: string, v: unknown) => onChange(value.map((r, j) => (i === j ? { ...r, [k]: v } : r))), drop: (i: number) => onChange(value.filter((_, j) => j !== i)), add: (r: object) => onChange([...value, r]) })
const Ranges = ({ value, onChange }: { value: any[]; onChange: (v: any[]) => void }) => {
  const r = useRows(value, onChange)
  return <div className="rows">{value.map((x, i) => <div key={i} style={{ gridTemplateColumns: '1.300fr repeat(4, 1fr) auto' }}>
    <Select aria-label="Sex" blank="Everyone" value={x.gender ?? ''} onChange={(e) => r.put(i, 'gender', e.target.value)} options={[['MALE', 'Male'], ['FEMALE', 'Female'], ['OTHER', 'Other']]} />
    {([['ageMin', 'From age'], ['ageMax', 'To age'], ['low', 'Low'], ['high', 'High']] as const).map(([k, l]) => <Input key={k} aria-label={l} placeholder={l} inputMode="decimal" value={x[k] ?? ''} onChange={(e) => r.put(i, k, e.target.value)} />)}<Remove onClick={() => r.drop(i)} /></div>)}
    <div><Button small onClick={() => r.add({ gender: '', ageMin: 0, ageMax: 150, low: '', high: '' })}><Plus size={14} aria-hidden />Add range</Button></div></div>
}
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const minutes = (s: string) => { const [h = 0, m = 0] = s.split(':').map(Number); return h * 60 + m }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const Hours = ({ value, onChange }: { value: any[]; onChange: (v: any[]) => void }) => {
  const r = useRows(value, onChange)
  return <div className="rows">{value.map((x, i) => <div key={i} style={{ gridTemplateColumns: '1.300fr 1fr 1fr .9fr auto' }}>
    <Select aria-label="Day" value={String(x.weekday)} onChange={(e) => r.put(i, 'weekday', Number(e.target.value))} options={DAYS.map((d, n) => [String(n), d])} />
    <Input type="time" aria-label="From" value={clock(x.startMinute)} onChange={(e) => r.put(i, 'startMinute', minutes(e.target.value))} /><Input type="time" aria-label="To" value={clock(x.endMinute)} onChange={(e) => r.put(i, 'endMinute', minutes(e.target.value))} />
    <Select aria-label="Length" value={String(x.slotMinutes)} onChange={(e) => r.put(i, 'slotMinutes', Number(e.target.value))} options={[10, 15, 20, 30, 45, 60].map((n) => [String(n), `${n} min`])} /><Remove onClick={() => r.drop(i)} /></div>)}
    <div><Button small onClick={() => r.add({ weekday: 1, startMinute: 600, endMinute: 780, slotMinutes: 20 })}><Plus size={14} aria-hidden />Add hours</Button></div></div>
}
const Ref = ({ f, value, onChange }: { f: F; value: string; onChange: (v: string) => void }) => {
  const q = useGet(`/admin/catalog/${f.from}?limit=200${f.filter ?? ''}`)
  return <Select blank="Choose" value={value} onChange={(e) => onChange(e.target.value)} options={(q.data?.items ?? []).map((r: any) => [r.id, r.name])} />
}

const Control = ({ f, control, error }: { f: F; control: Control<any>; error?: string }) => (
  <Controller name={f.name} control={control} render={({ field }) => {
    if (f.kind === 'bool') return <div className="wide"><Check label={f.label} checked={field.value} onChange={(e) => field.onChange(e.target.checked)} /></div>
    const big = ['long', 'body', 'lines', 'parameters', 'ranges', 'hours'].includes(f.kind!) || f.wide
    const p = { value: field.value, onChange: field.onChange, onBlur: field.onBlur, ref: field.ref }
    return <Field label={f.optional ? `${f.label} (optional)` : f.label} hint={f.hint} error={error} wide={big}>{
      f.kind === 'long' || f.kind === 'lines' ? <Textarea {...p} rows={3} /> : f.kind === 'body' ? <Textarea {...p} rows={16} />
      : f.kind === 'choice' ? <Select {...p} blank={f.optional ? 'None' : undefined} options={f.options!} /> : f.kind === 'ref' ? <Ref f={f} value={field.value} onChange={field.onChange} />
      : f.kind === 'parameters' ? <Parameters value={field.value} onChange={field.onChange} /> : f.kind === 'ranges' ? <Ranges value={field.value} onChange={field.onChange} /> : f.kind === 'hours' ? <Hours value={field.value} onChange={field.onChange} />
      : <Input {...p} type={f.kind === 'when' ? 'datetime-local' : f.kind === 'color' ? 'color' : 'text'} inputMode={['int', 'money', 'number', 'discount'].includes(f.kind!) ? 'decimal' : undefined} />
    }</Field>
  }} />
)

const Editor = ({ name, row, onClose }: { name: AdminResource; row: any | null; onClose: () => void }) => {
  const s = SCREENS[name], [ask, setAsk] = useState(false)
  const { control, handleSubmit, setError, formState } = useForm<any>({ defaultValues: Object.fromEntries(s.fields.map((f) => [f.name, toForm(f, row?.[f.name], row)])) })
  const put = (issues: { path: string; message: string }[]) => {
    issues.forEach((i) => setError(i.path.split('.')[0]!, { message: i.message }, { shouldFocus: true }))
  }
  const save = useAct((b: object) => request(row ? 'PATCH' : 'POST', `/admin/catalog/${name}${row ? `/${row.id}` : ''}`, b), { done: 'Saved', then: onClose, fail: (e) => put(e.details ?? [{ path: 'root', message: e.code === 'DUPLICATE' ? 'Another entry already uses this name or code.' : e.message }]) })
  const del = useAct(() => request('DELETE', `/admin/catalog/${name}/${row.id}`), { done: 'Deleted', then: onClose })
  const submit = handleSubmit((v) => {
    const body = Object.fromEntries(s.fields.map((f) => [f.name, fromForm(f, v[f.name], v)]))
    // The same contract the server uses, so mistakes show before sending.
    const r = adminSchemas[name].safeParse(body), rule = adminRefinements[name]
    if (!r.success) return put(r.error.issues.map((i) => {
      const typed = (body as any)[String(i.path[0])]
      const message = typed === '' || typed === undefined ? 'This is needed' : i.code === 'invalid_type' ? 'Enter a number' : i.code === 'invalid_format' ? 'This is not in the right format' : i.message
      return { path: i.path.join('.'), message }
    }))
    if (rule && !rule.check(r.data)) return put([{ path: rule.path.join('.'), message: rule.message }])
    save.mutate(r.data)
  })
  const err = (k: string) => formState.errors[k]?.message as string | undefined
  return (
    <Dialog side title={row ? `Edit ${s.label(row)}` : `New ${s.one}`} onClose={onClose}>
      <form noValidate onSubmit={submit}>
        <div className="form">{s.fields.map((f) => <Control key={f.name} f={f} control={control} error={err(f.name)} />)}</div>
        {err('root') && <p role="alert" style={{ color: 'var(--bad)', marginTop: 12 }}>{err('root')}</p>}
        <div className="dialog-foot">{row && <Button kind="quiet" style={{ marginRight: 'auto' }} onClick={() => setAsk(true)}>Delete</Button>}<Button onClick={onClose}>Go back</Button><Button kind="primary" type="submit" busy={save.isPending}>Save</Button></div>
      </form>
      {row && s.extra?.(row)}
      {ask && <Ask title={`Delete ${s.label(row)}?`} text="This cannot be undone. If bookings use it, hide it instead." confirm="Delete" danger busy={del.isPending} onClose={() => setAsk(false)} onYes={() => del.mutate()} />}
    </Dialog>
  )
}

export const Crud = ({ name }: { name: AdminResource }) => {
  const s = SCREENS[name], f = useFilters(), [edit, setEdit] = useState<any>(undefined)
  const q = useGet(`/admin/catalog/${name}${qs({ q: f.get('q'), page: f.page })}`, { keep: true })
  return (
    <Page title={s.many} sub={s.sub} actions={<Button kind="primary" onClick={() => setEdit(null)}><Plus size={16} aria-hidden />New {s.one}</Button>}>
      <div className="toolbar"><SearchBox value={f.get('q')} onChange={(q) => f.set({ q })} placeholder="Search" /></div>
      <Load q={q}>{(d) => <>
        <Panel flush><Table label={s.many} rows={d.items} cols={s.cols} onRow={setEdit} empty={{ title: f.get('q') ? 'Nothing matches' : `No ${s.many.toLowerCase()} yet` }} /></Panel>
        <Pager page={f.page} total={d.total} onPage={(p) => f.set({ page: String(p) })} />
      </>}</Load>
      {edit !== undefined && <Editor name={name} row={edit} onClose={() => setEdit(undefined)} />}
    </Page>
  )
}

// ───────────── Laboratory slots and scan prices ─────────────

const SlotCard = ({ s }: { s: any }) => {
  const [n, setN] = useState(String(s.capacity))
  const save = useAct((b: object) => request('PATCH', `/admin/slots/${s.id}`, b), { done: 'Slot updated' })
  return <div className={`slot ${s.active ? '' : 'off'}`}><div className="strong">{time(s.startAt)}</div><div className="small-text">{s.booked} of {s.capacity} booked</div><div className="row"><Input aria-label={`Places at ${time(s.startAt)}`} style={{ width: 62, minHeight: 30 }} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} /><Button small disabled={!n || Number(n) === s.capacity} busy={save.isPending} onClick={() => save.mutate({ capacity: Number(n) })}>Set</Button></div><Button small kind="quiet" onClick={() => save.mutate({ active: !s.active })}>{s.active ? 'Close slot' : 'Open slot'}</Button></div>
}
const LabExtras = ({ lab }: { lab: any }) => {
  const [date, setDate] = useState(today())
  const slots = useGet<any[]>(`/admin/slots?laboratoryId=${lab.id}&date=${date}`)
  return <div className="stack" style={{ marginTop: 26 }}>
    <div className="row between"><h3>Visit times</h3><Input type="date" aria-label="Day" style={{ width: 160 }} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
    <Load q={slots} rows={3}>{(rows) => rows.length ? <div className="slots">{rows.map((s) => <SlotCard key={s.id + s.capacity} s={s} />)}</div> : <p className="muted">No visit times on this day. They are created two weeks ahead.</p>}</Load>
    {lab.kind === 'IMAGING' && <Services id={lab.id} />}
  </div>
}
const Services = ({ id }: { id: string }) => {
  const tests = useGet('/admin/catalog/tests?limit=500'), now = useGet<any[]>(`/admin/centres/${id}/services`)
  return tests.data && now.data ? <ServiceForm id={id} scans={tests.data.items.filter((t: any) => t.modality)} now={now.data} /> : null
}
const ServiceForm = ({ id, scans, now }: { id: string; scans: any[]; now: any[] }) => {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(now.map((s) => [s.testId, String(s.price / 100)])))
  const save = useAct(() => request('PUT', `/admin/centres/${id}/services`, Object.entries(v).filter(([, p]) => p !== '').map(([testId, p]) => ({ testId, price: Math.round(Number(p) * 100) }))), { done: 'Scan prices saved' })
  return <div className="stack"><h3>Scans and prices (₹)</h3><p className="muted small-text">Leave a price empty if the centre does not offer that scan.</p>{scans.map((t) => <div key={t.id} className="row between"><label htmlFor={t.id}>{t.name}</label><Input id={t.id} style={{ width: 110 }} inputMode="decimal" value={v[t.id] ?? ''} onChange={(e) => setV({ ...v, [t.id]: e.target.value.replace(/[^\d.]/g, '') })} /></div>)}<div><Button busy={save.isPending} onClick={() => save.mutate()}>Save scan prices</Button></div></div>
}
