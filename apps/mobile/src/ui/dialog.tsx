import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { create } from 'zustand'
import type { Tone } from '@glocal-health/shared'
import { C, R, TONE, shadow } from '@/lib/theme'
import { Button, Field, Icon, T } from './index'

interface Ask { title: string; body?: string; action: string; danger?: boolean; input?: string; resolve: (v: string | null) => void }
const useHost = create<{ ask: Ask | null; toast: { text: string; tone: Tone } | null }>(() => ({ ask: null, toast: null }))

export const toast = (text: string, tone: Tone = 'success') => useHost.setState({ toast: { text, tone } })
/** Our own dialog, because Alert does nothing on web. */
export const confirm = (o: Omit<Ask, 'resolve' | 'input'>) => new Promise<boolean>((r) => useHost.setState({ ask: { ...o, resolve: (v) => r(v !== null) } }))
/** Asks for a short text. Resolves to null when dismissed. */
export const askText = (o: Omit<Ask, 'resolve' | 'input'> & { input: string }) => new Promise<string | null>((resolve) => useHost.setState({ ask: { ...o, resolve } }))

export const DialogHost = () => {
  const { ask, toast: t } = useHost()
  const inset = useSafeAreaInsets()
  const [text, setText] = useState('')
  useEffect(() => setText(''), [ask])
  useEffect(() => {
    if (!t) return
    const h = setTimeout(() => useHost.setState({ toast: null }), 4200)
    return () => clearTimeout(h)
  }, [t])
  const close = (v: string | null) => { ask?.resolve(v); useHost.setState({ ask: null }) }
  return (
    <>
      {ask && (
        <View style={s.shade} role="dialog" aria-modal aria-label={ask.title}>
          <Pressable aria-label="Close" style={s.fill} onPress={() => close(null)} />
          <View style={s.box}>
            <T v="h2">{ask.title}</T>
            {ask.body && <T c={C.sub}>{ask.body}</T>}
            {ask.input && <Field label={ask.input} value={text} onChangeText={setText} autoFocus maxLength={200} />}
            <Button label={ask.action} kind={ask.danger ? 'danger' : 'primary'} disabled={!!ask.input && text.trim().length < 3} onPress={() => close(text.trim())} />
            <Button label="Not now" kind="outline" onPress={() => close(null)} />
          </View>
        </View>
      )}
      {t && (
        <Pressable role="alert" onPress={() => useHost.setState({ toast: null })} style={[s.toast, { top: inset.top + 12, backgroundColor: TONE[t.tone].bg }]}>
          <Icon name={t.tone === 'danger' ? 'alert-circle' : t.tone === 'info' ? 'bell' : 'check-circle'} color={TONE[t.tone].fg} size={20} />
          <T v="small" c={TONE[t.tone].fg} style={{ flex: 1 }}>{t.text}</T>
        </Pressable>
      )}
    </>
  )
}
const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const
const s = StyleSheet.create({
  fill,
  shade: { ...fill, backgroundColor: 'rgba(8,30,28,.5)', justifyContent: 'center', alignItems: 'center', padding: 20, zIndex: 50 },
  box: { backgroundColor: C.card, borderRadius: R.lg, padding: 22, gap: 14, width: '100%', maxWidth: 420 },
  toast: { position: 'absolute', left: 16, right: 16, borderRadius: R.md, padding: 14, flexDirection: 'row', gap: 10, alignItems: 'center', zIndex: 60, ...shadow },
})
