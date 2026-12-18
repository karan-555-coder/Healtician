import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import WebView from 'react-native-webview'
import { R } from '@/lib/theme'
import { mapHtml, mapState, type MapProps } from './map-html'

export const Map = (p: MapProps) => {
  const ref = useRef<WebView<object>>(null)
  const [html] = useState(() => mapHtml(p))
  const state = mapState(p)
  useEffect(() => { ref.current?.injectJavaScript(`window.up&&up(${state});true`) }, [state])
  const onMessage = (data: string) => { try { const d = JSON.parse(data); if (d.pick) p.onPick?.(d.pick) } catch { /* not ours */ } }
  return (
    <View aria-label={p.label} style={{ height: p.height ?? 280, borderRadius: R.lg, overflow: 'hidden' }}>
      <WebView<object> ref={ref} source={{ html, baseUrl: 'https://glocalhealth.example' }} originWhitelist={['*']} onMessage={(e) => onMessage(e.nativeEvent.data)} />
    </View>
  )
}
