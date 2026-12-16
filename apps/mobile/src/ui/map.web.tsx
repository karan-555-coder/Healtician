import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { R } from '@/lib/theme'
import { mapHtml, mapState, type MapProps } from './map-html'

export const Map = (p: MapProps) => {
  const ref = useRef<HTMLIFrameElement>(null)
  const pick = useRef(p.onPick)
  const [html] = useState(() => mapHtml(p))
  const state = mapState(p)
  const push = () => ref.current?.contentWindow?.postMessage({ map: JSON.parse(state) }, '*')
  useEffect(() => { pick.current = p.onPick })
  useEffect(push, [state])
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || typeof e.data !== 'string') return
      try { const d = JSON.parse(e.data); if (d.pick) pick.current?.(d.pick) } catch { /* not ours */ }
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [])
  return (
    <View style={{ height: p.height ?? 280, borderRadius: R.lg, overflow: 'hidden' }}>
      <iframe ref={ref} title={p.label} srcDoc={html} onLoad={push} style={{ border: 0, width: '100%', height: '100%' }} />
    </View>
  )
}
