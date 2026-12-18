import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONE, type BookingStatus, type Tone } from '@glocal-health/shared'
import { ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Inbox, LoaderCircle, Search, X } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError, useToasts } from './lib'

type Kind = 'primary' | 'plain' | 'quiet' | 'danger'
export const Button = ({ kind = 'plain', busy, small, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; busy?: boolean; small?: boolean }) => (
  <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={`btn ${kind} ${small ? 'small' : ''} ${className}`}>
    {busy && <LoaderCircle className="spin" size={15} aria-hidden />}
    {children}
  </button>
)

// ───────────── Fields ─────────────

const FieldId = createContext<{ id: string; err?: string } | null>(null)
const useFieldProps = () => {
  const f = useContext(FieldId)
  return f ? { id: f.id, 'aria-invalid': f.err ? true : undefined, 'aria-describedby': f.err ? `${f.id}-e` : undefined } : {}
}
export const Field = ({ label, error, hint, children, wide }: { label: string; error?: string; hint?: string; children: ReactNode; wide?: boolean }) => {
  const id = useId()
  return (
    <div className={`field ${wide ? 'wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <FieldId value={{ id, err: error }}>{children}</FieldId>
      {error ? <p className="err" id={`${id}-e`}>{error}</p> : hint ? <p className="hint">{hint}</p> : null}
    </div>
  )
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) => <input {...useFieldProps()} {...p} className={`input ${p.className ?? ''}`} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) => <textarea rows={4} {...useFieldProps()} {...p} className="input" />
export const Select = ({ options, blank, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { options: (string | [string, string])[]; blank?: string; ref?: React.Ref<HTMLSelectElement> }) => (
  <select {...useFieldProps()} {...p} className="input">
    {blank !== undefined && <option value="">{blank}</option>}
    {options.map((o) => { const [v, l] = typeof o === 'string' ? [o, o] : o; return <option key={v} value={v}>{l}</option> })}
  </select>
)
export const Check = ({ label, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; ref?: React.Ref<HTMLInputElement> }) => <label className="check"><input type="checkbox" {...p} /><span>{label}</span></label>

// ───────────── Status ─────────────

export const Badge = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>
export const BookingBadge = ({ status }: { status: BookingStatus }) => <Badge tone={BOOKING_STATUS_TONE[status]}>{BOOKING_STATUS_LABELS[status]}</Badge>
const TONES: Record<string, Tone> = { PAID: 'success', ACTIVE: 'success', PUBLISHED: 'success', COMPLETED: 'success', RESOLVED: 'success', REVIEWED: 'success', PROCESSED: 'success', PENDING: 'warning', DRAFT: 'warning', OPEN: 'warning', UPLOADED: 'warning', PENDING_PAYMENT: 'warning', FAILED: 'danger', SUSPENDED: 'danger', REJECTED: 'danger', CANCELLED: 'danger', NO_SHOW: 'danger', SCHEDULED: 'info', IN_REVIEW: 'info', IN_PROGRESS: 'info', REFUNDED: 'neutral', PARTIALLY_REFUNDED: 'neutral' }
export const words = (s: string) => { const t = s.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1) }
export const State = ({ value }: { value: string }) => <Badge tone={TONES[value]}>{words(value)}</Badge>

// ───────────── Page parts ─────────────

export const Page = ({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) => {
  useEffect(() => { document.title = `${title} · Glocal Health Console` }, [title])
  return (
    <>
      <header className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{actions && <div className="row">{actions}</div>}</header>
      {children}
    </>
  )
}
export const Panel = ({ title, actions, children, flush }: { title?: string; actions?: ReactNode; children: ReactNode; flush?: boolean }) => (
  <section className={`panel ${flush ? 'flush' : ''}`}>{title && <div className="panel-head"><h2>{title}</h2>{actions}</div>}{children}</section>
)
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
export const Empty = ({ title = 'Nothing here yet', text }: { title?: string; text?: string }) => <div className="empty"><Inbox size={28} aria-hidden /><h3>{title}</h3>{text && <p>{text}</p>}</div>
export const Skeleton = ({ rows = 6 }: { rows?: number }) => <div className="skeleton" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>
export const Failed = ({ error, retry }: { error: ApiError; retry: () => void }) => <div className="empty" role="alert"><CircleAlert size={28} aria-hidden /><h3>{error.message}</h3>{error.status !== 403 && <Button onClick={retry}>Try again</Button>}</div>

interface Q<T> { data?: T; error: ApiError | null; refetch: () => unknown }
export const Load = <T,>({ q, children, rows }: { q: Q<T>; children: (d: T) => ReactNode; rows?: number }) =>
  q.data !== undefined ? <>{children(q.data)}</> : q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Skeleton rows={rows} />

// ───────────── Tables ─────────────

export interface Col<T> { head: string; cell: (r: T) => ReactNode; num?: boolean; hide?: boolean }
export const Table = ({ rows, cols, onRow, label, empty }: { rows: any[]; cols: Col<any>[]; onRow?: (r: any) => void; label: string; empty?: { title: string; text?: string } }) =>
  rows.length === 0 ? <Empty {...empty} /> : (
    <div className="table-wrap">
      <table aria-label={label}>
        <thead><tr>{cols.map((c) => <th key={c.head} className={`${c.num ? 'num' : ''} ${c.hide ? 'hide' : ''}`} scope="col">{c.head}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className={onRow ? 'click' : ''} onClick={onRow && ((e) => { if (!(e.target as HTMLElement).closest('button,a,input,select,label')) onRow(r) })}>
            {cols.map((c, i) => <td key={c.head} className={`${c.num ? 'num' : ''} ${c.hide ? 'hide' : ''}`}>{i === 0 && onRow ? <button type="button" className="cell-link" onClick={() => onRow(r)}>{c.cell(r)}</button> : c.cell(r)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )

/** Filters live in the URL, so a view can be bookmarked or shared. */
export const useFilters = () => {
  const [sp, setSp] = useSearchParams()
  const set = (patch: Record<string, string | undefined>) => setSp((old) => {
    const next = new URLSearchParams(old)
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    if (!('page' in patch)) next.delete('page')
    return next
  }, { replace: true })
  return { get: (k: string) => sp.get(k) ?? '', page: Number(sp.get('page') ?? 1), set }
}
export const SearchBox = ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) => {
  const [v, setV] = useState(value)
  const last = useRef(value)
  useEffect(() => {
    if (v === last.current) return
    const t = setTimeout(() => { last.current = v; onChange(v.trim()) }, 300)
    return () => clearTimeout(t)
  })
  return <div className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>
}
export const Pager = ({ page, total, size = 20, onPage }: { page: number; total: number; size?: number; onPage: (p: number) => void }) => {
  const pages = Math.max(1, Math.ceil(total / size))
  return total === 0 ? null : (
    <nav className="pager" aria-label="Pages">
      <span>{(page - 1) * size + 1} to {Math.min(total, page * size)} of {total.toLocaleString('en-IN')}</span>
      <Button small kind="quiet" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></Button>
      <Button small kind="quiet" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></Button>
    </nav>
  )
}
export const Tabs = ({ value, onChange, items, label }: { value: string; onChange: (v: string) => void; items: [string, string][]; label: string }) => (
  <div className="tabs" role="group" aria-label={label}>{items.map(([v, l]) => <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>
)

// ───────────── Dialogs ─────────────

/** Native <dialog>: focus trap, Escape and the inert background come from the browser. */
export const Dialog = ({ title, onClose, children, side }: { title: string; onClose: () => void; children: ReactNode; side?: boolean }) => {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  const id = useId()
  return (
    <dialog ref={ref} className={side ? 'side' : ''} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="dialog-head"><h2 id={id}>{title}</h2><Button kind="quiet" small aria-label="Close" onClick={onClose}><X size={18} /></Button></div>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}
export const Ask = ({ title, text, confirm, danger, reason, busy, onClose, onYes }: { title: string; text?: string; confirm: string; danger?: boolean; reason?: string; busy?: boolean; onClose: () => void; onYes: (reason: string) => void }) => {
  const [v, setV] = useState('')
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onYes(v.trim()) }}>
        {text && <p className="lead">{text}</p>}
        {reason && <Field label={reason}><Input autoFocus required minLength={3} maxLength={200} value={v} onChange={(e) => setV(e.target.value)} /></Field>}
        <div className="dialog-foot"><Button onClick={onClose}>Go back</Button><Button kind={danger ? 'danger' : 'primary'} type="submit" busy={busy}>{confirm}</Button></div>
      </form>
    </Dialog>
  )
}

export const Toasts = () => (
  <div className="toasts" role="status" aria-live="polite" popover="manual" ref={(el) => {
    // Shown again after each change, so toasts sit above an open dialog.
    if (el) { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover() }
  }}>
    {useToasts().map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.tone === 'good' ? <CircleCheck size={17} aria-hidden /> : <CircleAlert size={17} aria-hidden />}{t.text}</div>)}
  </div>
)
