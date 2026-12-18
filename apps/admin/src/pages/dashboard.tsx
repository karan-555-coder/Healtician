import { BOOKING_STATUS_LABELS, formatMoney, type BookingStatus } from '@glocal-health/shared'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Bars, TimeChart } from '../charts'
import { today, useCan, useGet } from '../lib'
import { Empty, Facts, Load, Page, Panel, Tabs } from '../ui'

const short = (paise: number) => {
  const r = paise / 100
  return r >= 1e7 ? `₹${+(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${+(r / 1e5).toFixed(1)}L` : r >= 1000 ? `₹${+(r / 1000).toFixed(1)}k` : `₹${Math.round(r)}`
}
const Kpi = ({ label, value, previous, money }: { label: string; value: number; previous: number; money?: boolean }) => {
  const change = previous ? Math.round(((value - previous) / previous) * 100) : null
  return (
    <div className="kpi">
      <span>{label}</span>
      <strong>{money ? formatMoney(value) : value.toLocaleString('en-IN')}</strong>
      <small>{change === null ? 'No earlier period to compare' : change === 0 ? 'Same as before' : <><b className={change > 0 ? 'up' : 'down'}>{change > 0 ? 'Up' : 'Down'} {Math.abs(change)}%</b> on the period before</>}</small>
    </div>
  )
}
const SERVICES = { payments: 'Payments', sms: 'Text messages', email: 'Email', video: 'Video calls', ai: 'AI', storage: 'Files', redis: 'Cache', routing: 'Road distance' } as const

export const Dashboard = () => {
  const [days, setDays] = useState('30')
  const q = useGet(`/admin/dashboard?days=${days}`, { every: 60_000, keep: true })
  const can = useCan()
  return (
    <Page title="Dashboard" actions={<Tabs label="Period" value={days} onChange={setDays} items={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} />}>
      <Load q={q} rows={10}>{(d) => {
        const a = d.attention
        const todo: [number, string, string, boolean][] = [
          [a.visitsToday, 'Visits today', `/bookings?date=${today()}`, can('bookings.read')],
          [a.unassigned, 'Home visits without a collector', '/bookings?status=CONFIRMED&type=HOME_COLLECTION', can('bookings.read')],
          [a.drafts, 'Reports waiting for results', '/reports?status=DRAFT', can('reports.read')],
          [a.toVerify, 'Reports to check and sign', '/reports?status=IN_REVIEW', can('reports.read')],
          [a.late, 'Reports past their promised time', '/bookings?todo=late', can('bookings.read')],
          [a.prints, 'Printed reports to post', '/bookings?todo=print', can('bookings.read')],
          [a.tickets, 'Open support tickets', '/support?status=OPEN', can('support.manage')],
          [a.prescriptions, 'Prescriptions to review', '/prescriptions?status=UPLOADED', can('support.manage')],
        ]
        return (
          <>
            {d.integrations.demoMode && <p className="demo-note"><TriangleAlert size={16} aria-hidden />Demo mode is on. Payments, codes, tracking and reports may be test data.</p>}
            <div className="kpis">
              <Kpi label="Net revenue" money {...d.kpis.revenue} />
              <Kpi label="Bookings" {...d.kpis.bookings} />
              <Kpi label="New customers" {...d.kpis.customers} />
              <Kpi label="Revenue per booking" money {...d.kpis.average} />
            </div>
            <div className="split">
              <div className="stack">
                <TimeChart title="Net revenue" kind="line" format={short} points={d.daily.map((x: any) => ({ day: x.day, value: x.revenue }))} />
                <TimeChart title="Bookings" kind="bar" format={(n) => String(Math.round(n))} points={d.daily.map((x: any) => ({ day: x.day, value: x.bookings }))} />
                <Panel title="Most booked">{d.top.length ? <Bars rows={d.top.map((t: any) => ({ name: t.name, value: t.count, text: `${t.count} booked, ${formatMoney(t.revenue)}` }))} /> : <Empty title="No bookings in this period" />}</Panel>
              </div>
              <div className="stack">
                <Panel title="Needs attention"><div className="attention">{todo.filter((t) => t[3]).map(([n, label, to]) => <Link key={label} to={to}><span>{label}</span><span className="row"><b>{n}</b><ChevronRight size={15} aria-hidden /></span></Link>)}</div></Panel>
                <Panel title="Bookings by status">{d.byStatus.length ? <Bars rows={[...d.byStatus].sort((x: any, y: any) => y.count - x.count).map((s: any) => ({ name: BOOKING_STATUS_LABELS[s.status as BookingStatus], value: s.count }))} /> : <Empty title="No bookings yet" />}</Panel>
                <Panel title="Connected services">
                  <Facts rows={Object.entries(SERVICES).map(([k, label]) => [label, d.integrations[k]])} />
                  {a.failedJobs > 0 && <p className="small-text" style={{ marginTop: 10, color: 'var(--bad)' }}>{a.failedJobs} background jobs failed. Check the server log.</p>}
                </Panel>
              </div>
            </div>
          </>
        )
      }}</Load>
    </Page>
  )
}
