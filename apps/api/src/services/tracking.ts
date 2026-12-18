import { haversineKm } from '@glocal-health/shared'
import { cache, db, demoMode, log } from '../core'
import { roadRoute } from '../integrations'
import { realtime } from './notify'

interface Point { lat: number; lng: number }
export interface LiveLocation extends Point { heading: number | null; simulated: boolean; at: string }
export interface Eta { km: number; minutes: number; source: 'road' | 'estimate' }

/** City roads are longer than straight lines, and two-wheelers average about 20 km/h in traffic. */
const ROAD_FACTOR = 1.35
const CITY_KMH = 20
export const estimateEta = (from: Point, to: Point): Eta => {
  const km = haversineKm(from, to) * ROAD_FACTOR
  return { km: Math.round(km * 10) / 10, minutes: Math.max(1, Math.round((km / CITY_KMH) * 60)), source: 'estimate' }
}
const eta = async (bookingId: string, from: Point, to: Point): Promise<Eta> => {
  // Road routing is refreshed at most every 30 s per booking.
  const road = await cache.wrap(`eta:${bookingId}`, 30, async () => ({ r: await roadRoute(from, to) }))
  return road.r ? { km: Math.round(road.r.km * 10) / 10, minutes: Math.max(1, Math.round(road.r.minutes)), source: 'road' } : estimateEta(from, to)
}

export const bearing = (a: Point, b: Point) => {
  const r = Math.PI / 180
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r)
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r)
  return (Math.atan2(y, x) / r + 360) % 360
}

export const recordLocation = async (
  collectorId: string,
  booking: { id: string; destLat: number | null; destLng: number | null },
  loc: Point & { accuracy?: number | null; heading?: number | null; speed?: number | null },
  simulated = false,
) => {
  const live: LiveLocation = { lat: loc.lat, lng: loc.lng, heading: loc.heading ?? null, simulated, at: new Date().toISOString() }
  await cache.set(`loc:${booking.id}`, live, 3600)
  // Every fix is broadcast; the database keeps one per 15 s.
  if (!(await cache.get(`locsaved:${booking.id}`))) {
    await cache.set(`locsaved:${booking.id}`, 1, 15)
    await db.collectorLocation.create({ data: { collectorId, bookingId: booking.id, lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy, heading: loc.heading, speed: loc.speed, simulated } })
  }
  const msg = { bookingId: booking.id, location: live, eta: booking.destLat != null ? await eta(booking.id, loc, { lat: booking.destLat, lng: booking.destLng! }) : null }
  realtime.emit(`booking:${booking.id}`, 'tracking', msg)
  realtime.emit('ops', 'tracking', msg)
  return msg
}

export const lastLocation = async (bookingId: string): Promise<LiveLocation | null> => {
  const hot = await cache.get<LiveLocation>(`loc:${bookingId}`)
  if (hot) return hot
  const row = await db.collectorLocation.findFirst({ where: { bookingId }, orderBy: { recordedAt: 'desc' } })
  return row && { lat: row.lat, lng: row.lng, heading: row.heading, simulated: row.simulated, at: row.recordedAt.toISOString() }
}

export const trackingSnapshot = async (b: { id: string; status: string; destLat: number | null; destLng: number | null }) => {
  if (b.status !== 'COLLECTOR_EN_ROUTE' && b.status !== 'COLLECTOR_ARRIVED') return { location: null, eta: null }
  const location = await lastLocation(b.id)
  return { location, eta: location && b.destLat != null ? await eta(b.id, location, { lat: b.destLat, lng: b.destLng! }) : null }
}

const TICK_MS = 4000
const SIM_KMH = 30
const SIM_START_KM = 6

/**
 * Demo only. Drives a collector from the direction of the lab to the customer when no phone is
 * reporting GPS. Every point is flagged `simulated` and labelled in the apps.
 */
export const simulateTick = async () => {
  const trips = await db.booking.findMany({
    where: { status: 'COLLECTOR_EN_ROUTE', destLat: { not: null } },
    include: { laboratory: true, assignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, take: 1 } },
    take: 50,
  })
  for (const b of trips) {
    const collectorId = b.assignments[0]?.collectorId
    if (!collectorId) continue
    const last = await lastLocation(b.id)
    if (last && !last.simulated && Date.now() - Date.parse(last.at) < 60_000) continue // A real phone is reporting.
    const dest = { lat: b.destLat!, lng: b.destLng! }
    // Collectors work near the customer, so a far-off lab is not where the trip starts.
    const away = haversineKm(b.laboratory, dest), near = away > SIM_START_KM ? SIM_START_KM / away : 1
    const from = last ?? { lat: dest.lat + (b.laboratory.lat - dest.lat) * near, lng: dest.lng + (b.laboratory.lng - dest.lng) * near }
    const left = haversineKm(from, dest)
    if (left < 0.06) continue
    const step = Math.min(1, ((SIM_KMH / ROAD_FACTOR) * (TICK_MS / 3600_000)) / left)
    // A gentle weave, so the path does not look like a ruler line.
    const sway = Math.sin(Date.now() / 25_000) * 0.00012
    const next = { lat: from.lat + (dest.lat - from.lat) * step + sway, lng: from.lng + (dest.lng - from.lng) * step - sway }
    await recordLocation(collectorId, b, { ...next, heading: bearing(from, dest) }, true)
  }
}
export const startSimulator = () => {
  if (!demoMode) return () => {}
  let busy = false
  const t = setInterval(async () => {
    if (busy) return
    busy = true
    await simulateTick().catch((err) => log.warn({ err }, 'simulator tick failed'))
    busy = false
  }, TICK_MS)
  return () => clearInterval(t)
}
