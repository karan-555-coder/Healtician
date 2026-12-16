import { useState, type PointerEvent } from 'react'
import { Button } from './ui'

export interface Point { day: string; value: number }
const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const W = 640, H = 190, L = 52, B = 22, T = 10

const nice = (max: number, least: number) => {
  if (max <= least) return least
  const p = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 4, 5, 8, 10].map((m) => m * p).find((n) => n >= max)!
}

/** One measure over time, as a line or as bars, with a hover readout and a table. */
export const TimeChart = ({ title, points, format, kind }: { title: string; points: Point[]; format: (n: number) => string; kind: 'line' | 'bar' }) => {
  const [at, setAt] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const max = nice(Math.max(...points.map((p) => p.value), 0), kind === 'line' ? 10_000 : 4)
  const step = (W - L - 8) / points.length
  const x = (i: number) => L + step * (i + 0.5)
  const y = (v: number) => T + (H - T - B) * (1 - Math.max(0, v) / max)
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setAt(Math.min(points.length - 1, Math.max(0, Math.floor((((e.clientX - r.left) / r.width) * W - L) / step))))
  }
  const total = points.reduce((s, p) => s + p.value, 0)
  const every = Math.ceil(points.length / 6)
  const bar = Math.min(18, step - 2)
  return (
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2><Button small kind="quiet" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button></div>
      {table ? (
        <div className="table-wrap" style={{ maxHeight: 210 }}><table><thead><tr><th scope="col">Day</th><th scope="col" className="num">{title}</th></tr></thead><tbody>{points.map((p) => <tr key={p.day}><td>{label(p.day)}</td><td className="num">{format(p.value)}</td></tr>)}</tbody></table></div>
      ) : (
        <div className="chart">
          {at !== null && <div className="tip" style={{ left: `${Math.min(88, Math.max(12, (x(at) / W) * 100))}%` }}><b>{format(points[at]!.value)}</b>{label(points[at]!.day)}</div>}
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${format(total)} in total over ${points.length} days`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
            {[0, 0.5, 1].map((f) => <g key={f}><line className="grid" x1={L} x2={W - 8} y1={y(max * f)} y2={y(max * f)} /><text x={L - 8} y={y(max * f) + 4} textAnchor="end">{format(max * f)}</text></g>)}
            {points.map((p, i) => i % every === 0 && <text key={p.day} x={x(i)} y={H - 4} textAnchor="middle">{label(p.day)}</text>)}
            {kind === 'bar'
              ? points.map((p, i) => p.value > 0 && <path key={p.day} d={`M${x(i) - bar / 2},${y(0)}V${y(p.value) + 4}q0,-4 4,-4h${bar - 8}q4,0 4,4V${y(0)}z`} fill="var(--chart)" opacity={at === null || at === i ? 1 : 0.45} />)
              : <>
                  <path d={`M${x(0)},${y(0)}${points.map((p, i) => `L${x(i)},${y(p.value)}`).join('')}L${x(points.length - 1)},${y(0)}z`} fill="var(--chart)" opacity=".1" />
                  <path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join('')} fill="none" stroke="var(--chart)" strokeWidth="2" strokeLinejoin="round" />
                  {at !== null && <><line x1={x(at)} x2={x(at)} y1={T} y2={y(0)} stroke="var(--line-strong)" /><circle cx={x(at)} cy={y(points[at]!.value)} r="5" fill="var(--chart)" stroke="#fff" strokeWidth="2" /></>}
                </>}
          </svg>
        </div>
      )}
    </section>
  )
}

export const Bars = ({ rows }: { rows: { name: string; value: number; text?: string }[] }) => {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return <ul className="bars">{rows.map((r) => <li key={r.name}><span>{r.name}</span><b>{r.text ?? r.value}</b><i style={{ width: `${(r.value / max) * 100}%` }} /></li>)}</ul>
}
