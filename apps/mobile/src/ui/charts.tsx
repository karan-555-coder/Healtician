import { useState } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg'
import { num } from '@/lib/format'
import { C, F } from '@/lib/theme'
import { Row, T } from './index'

const BAND = '#E1F3E8'
/** Touch on phones reports locationX, a mouse reports offsetX. */
const xOf = (e: any): number | undefined => e.nativeEvent.offsetX ?? e.nativeEvent.locationX
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n))

export interface LinePoint { label: string; value: number; value2?: number | null }
/** One measure over time on one axis. Tap or hover to read a point. Low and high shade the reference range. */
export const LineChart = ({ points, unit, low, high, height = 170, names }: { points: LinePoint[]; unit: string; low?: number | null; high?: number | null; height?: number; names?: [string, string] }) => {
  const [w, setW] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const end = points.length - 1
  if (end < 0) return null
  const at = Math.min(picked ?? end, end), sel = points[at]!, last = points[end]!, two = last.value2 != null
  const all = points.flatMap((p) => [p.value, ...(p.value2 != null ? [p.value2] : [])]).concat(low ?? [], high ?? [])
  const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo || Math.abs(hi) || 1) * 0.15
  const base = height - 20, right = names ? 66 : 12
  const y = (v: number) => 10 + (1 - (v - lo + pad) / (hi - lo + pad * 2)) * (base - 14)
  const x = (i: number) => (end ? 10 + (i / end) * (w - 10 - right) : (w - right) / 2)
  const path = (k: 'value' | 'value2') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[k] ?? 0)}`).join('')
  const pick = (e: unknown) => { const px = xOf(e); if (px != null && w) setPicked(clamp(Math.round(((px - 10) / (w - 10 - right)) * end), end)) }
  const top = high != null ? y(high) : 0, bottom = low != null ? y(low) : base
  return (
    <View style={{ gap: 6 }}>
      <Row between><T v="small" c={C.sub}>{sel.label}</T><T v="h3">{sel.value}{two ? `/${sel.value2}` : ''} {unit}</T></Row>
      <Pressable aria-label={`Chart with ${points.length} points. ${last.label}: ${last.value}${two ? ` over ${last.value2}` : ''} ${unit}`} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPressIn={pick} onPointerMove={pick} style={{ height }}>
        {w > 0 && (
          <View pointerEvents="none">
            <Svg width={w} height={height}>
              {(low != null || high != null) && <Rect x={0} width={w - right + 6} y={top} height={Math.max(2, bottom - top)} fill={BAND} />}
              <Line x1={0} x2={w} y1={base} y2={base} stroke={C.line} />
              <Line x1={x(at)} x2={x(at)} y1={6} y2={base} stroke={C.faint} opacity={0.5} />
              {(two ? (['value', 'value2'] as const) : (['value'] as const)).map((k, n) => (
                <G key={k}>
                  <Path d={path(k)} stroke={n ? C.coral : C.brand} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                  {points.map((p, i) => (points.length <= 14 || i === at) && <Circle key={i} cx={x(i)} cy={y(p[k] ?? 0)} r={i === at ? 5.5 : 4} fill={n ? C.coral : C.brand} stroke={C.card} strokeWidth={2} />)}
                  {names && <SvgText x={w - right + 8} y={y(last[k] ?? 0) + 4} fontSize={11.5} fontFamily={F.s} fill={C.sub}>{names[n]}</SvgText>}
                </G>
              ))}
              <SvgText x={0} y={height - 4} fontSize={11} fontFamily={F.m} fill={C.sub}>{points[0]!.label}</SvgText>
              {end > 0 && <SvgText x={w - right + 10} y={height - 4} fontSize={11} fontFamily={F.m} fill={C.sub} textAnchor="end">{last.label}</SvgText>}
            </Svg>
          </View>
        )}
      </Pressable>
      {(low != null || high != null) && <Row gap={6}><View style={{ width: 14, height: 10, borderRadius: 3, backgroundColor: BAND, borderWidth: 1, borderColor: '#B9DFC8' }} /><T v="tiny" c={C.sub}>Shaded: reference range</T></Row>}
    </View>
  )
}

export const BarChart = ({ bars, unit, target, height = 150 }: { bars: { label: string; value: number }[]; unit: string; target?: number; height?: number }) => {
  const [w, setW] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const end = bars.length - 1
  if (end < 0) return null
  const at = Math.min(picked ?? end, end), sel = bars[at]!
  const h = height - 22, max = Math.max(target ?? 0, ...bars.map((b) => b.value), 1) * 1.08, step = w / bars.length, bw = Math.max(2, Math.min(24, step - 2))
  const pick = (e: unknown) => { const px = xOf(e); if (px != null && w) setPicked(clamp(Math.floor(px / step), end)) }
  return (
    <View style={{ gap: 6 }}>
      <Row between><T v="small" c={C.sub}>{sel.label}</T><T v="h3">{num(sel.value)} {unit}</T></Row>
      <Pressable aria-label={`Bar chart, ${bars.length} days. ${sel.label}: ${sel.value} ${unit}`} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPressIn={pick} onPointerMove={pick} style={{ height }}>
        {w > 0 && (
          <View pointerEvents="none">
            <Svg width={w} height={height}>
              {bars.map((b, i) => {
                const bh = Math.max(b.value ? 3 : 0, (b.value / max) * h), bx = i * step + (step - bw) / 2, r = Math.min(4, bw / 2, bh)
                return bh > 0 && <Path key={i} d={`M${bx},${h}v${-(bh - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${bh - r}z`} fill={C.brand} opacity={i === at ? 1 : 0.55} />
              })}
              <Line x1={0} x2={w} y1={h} y2={h} stroke={C.line} />
              {!!target && <Line x1={0} x2={w} y1={h - (target / max) * h} y2={h - (target / max) * h} stroke={C.ink} strokeDasharray="4 4" opacity={0.5} />}
              <SvgText x={0} y={height - 4} fontSize={11} fontFamily={F.m} fill={C.sub}>{bars[0]!.label}</SvgText>
              <SvgText x={w} y={height - 4} fontSize={11} fontFamily={F.m} fill={C.sub} textAnchor="end">{bars[end]!.label}</SvgText>
            </Svg>
          </View>
        )}
      </Pressable>
      {!!target && <T v="tiny" c={C.sub}>Dashed line: your goal of {num(target)}</T>}
    </View>
  )
}

export const Ring = ({ value, size = 120, label, color = C.brand, track = '#DCEAE8', ink = C.ink }: { value: number | null; size?: number; label: string; color?: string; track?: string; ink?: string }) => {
  const r = size / 2 - 7, len = 2 * Math.PI * r, mid = size / 2
  return (
    <View role="img" aria-label={`${label}: ${value ?? 'not enough data'}`} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute' }}>
        <Svg width={size} height={size}>
          <Circle cx={mid} cy={mid} r={r} stroke={track} strokeWidth={9} fill="none" />
          {value != null && <Circle cx={mid} cy={mid} r={r} stroke={color} strokeWidth={9} fill="none" strokeLinecap="round" strokeDasharray={`${(len * Math.min(100, value)) / 100} ${len}`} transform={`rotate(-90 ${mid} ${mid})`} />}
        </Svg>
      </View>
      <T v="h1" c={ink} style={{ fontSize: size * 0.27, lineHeight: size * 0.34 }}>{value ?? '–'}</T><T v="tiny" c={ink}>of 100</T>
    </View>
  )
}

/** Where a result sits against its range. The flag in words is always shown beside it. */
export const RangeBar = ({ value, low, high }: { value: number; low: number | null; high: number | null }) => {
  if (low == null && high == null) return null
  const a = low ?? 0, b = high ?? (a * 2 || 1), span = b - a || 1
  const pos = Math.max(2, Math.min(98, ((value - (a - span * 0.5)) / (span * 2)) * 100))
  return (
    <View style={{ height: 14, justifyContent: 'center' }} aria-hidden>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: '#E6EDEC' }}>
        <View style={{ position: 'absolute', left: low == null ? 0 : '25%', right: high == null ? 0 : '25%', top: 0, bottom: 0, borderRadius: 3, backgroundColor: '#A9D8BC' }} />
      </View>
      <View style={{ position: 'absolute', left: `${pos}%`, marginLeft: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: C.ink, borderWidth: 2, borderColor: C.card }} />
    </View>
  )
}
