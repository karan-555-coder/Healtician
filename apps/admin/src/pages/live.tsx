import { useQueryClient } from '@tanstack/react-query'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useGet, useLive, when } from '../lib'
import { Badge, BookingBadge, Empty, Load, Page, Panel } from '../ui'

const icon = (cls: string, size: number) => L.divIcon({ className: '', html: `<div class="pin ${cls}"></div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] })
const PATH = '/admin/bookings/live'

const LiveMap = ({ rows, focus }: { rows: any[]; focus: string | null }) => {
  const el = useRef<HTMLDivElement>(null), map = useRef<L.Map | null>(null), layer = useRef<L.LayerGroup | null>(null), fitted = useRef('')
  useEffect(() => {
    const m = L.map(el.current!, { center: [22.5, 79], zoom: 5 })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    return () => { m.remove(); map.current = null; fitted.current = '' }
  }, [])
  useEffect(() => {
    const g = layer.current!, pts: [number, number][] = []
    g.clearLayers()
    for (const b of rows) {
      // textContent, not HTML: names come from customers.
      const tip = document.createElement('span')
      const pin = (ll: [number, number], i: L.DivIcon, text: string) => { const t = tip.cloneNode() as HTMLElement; t.textContent = text; L.marker(ll, { icon: i, title: text, alt: text }).bindPopup(t).addTo(g); if (!focus || focus === b.id) pts.push(ll) }
      if (b.destLat != null) pin([b.destLat, b.destLng], icon('home', 24), `${b.customer}, ${b.code}`)
      if (b.location) {
        pin([b.location.lat, b.location.lng], icon(b.location.simulated ? 'sim' : '', 30), `${b.collector?.name ?? 'Collector'}${b.location.simulated ? ' (simulated)' : ''}`)
        if (b.destLat != null) L.polyline([[b.location.lat, b.location.lng], [b.destLat, b.destLng]], { color: '#0b7a75', weight: 2, dashArray: '5 7' }).addTo(g)
      }
    }
    // Move the view only when the set of bookings or the selection changes, so it never jumps while someone pans.
    const key = `${focus}|${rows.map((r) => r.id).join()}`
    if (pts.length && key !== fitted.current) { fitted.current = key; map.current!.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 14 }) }
  }, [rows, focus])
  return <div ref={el} className="map" role="region" aria-label="Map of collectors and homes" />
}

export const Live = () => {
  const qc = useQueryClient()
  const q = useGet<any[]>(PATH, { every: 30_000 })
  const [focus, setFocus] = useState<string | null>(null)
  useLive((e, d) => {
    if (e === 'tracking') qc.setQueryData<any[]>([PATH], (old) => old?.map((b) => (b.id === d.bookingId ? { ...b, location: d.location ?? b.location, eta: d.eta ?? b.eta } : b)))
    else if (e === 'booking:status') void qc.invalidateQueries({ queryKey: [PATH] })
  })
  return (
    <Page title="Live tracking" sub="Visits in the next 24 hours. Amber pins are simulated positions.">
      <Load q={q}>{(rows) => (
        <div className="split">
          <LiveMap rows={rows} focus={focus} />
          <Panel title={`${rows.length} ${rows.length === 1 ? 'visit' : 'visits'}`}>{rows.length === 0 ? <Empty title="Nobody is on the road" text="Visits appear once a collector is assigned." /> : rows.map((b) => (
            <div className="item" key={b.id}>
              <div><button type="button" className="cell-link" onClick={() => setFocus(focus === b.id ? null : b.id)}>{b.collector?.name ?? 'No collector'}</button><div className="muted small-text">To {b.customer}, {when(b.scheduledStart)}</div><Link className="small-text" to={`/bookings/${b.id}`}>{b.code}</Link></div>
              <div className="stack" style={{ justifyItems: 'end', gap: 4 }}><BookingBadge status={b.status} />{b.eta && <span className="small-text strong">{b.eta.minutes} min, {b.eta.km} km</span>}{b.location?.simulated && <Badge tone="warning">Simulated</Badge>}</div>
            </div>
          ))}</Panel>
        </div>
      )}</Load>
    </Page>
  )
}
