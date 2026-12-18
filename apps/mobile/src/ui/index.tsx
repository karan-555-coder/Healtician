import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { LinearGradient } from 'expo-linear-gradient'
import { router, type Href } from 'expo-router'
import { useState, type ReactNode } from 'react'
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { DEMO_DATA_LABEL, MEDICAL_DISCLAIMER, type Tone } from '@glocal-health/shared'
import { ApiError, api, errorText } from '@/lib/api'
import { queryClient } from '@/lib/query'
import { C, F, R, THEMES, TONE, WIDTH, shadow } from '@/lib/theme'
import { toast } from './dialog'

// ───────────── Text & icons ─────────────

const VARIANTS = {
  h1: { fontFamily: F.x, fontSize: 26, lineHeight: 33, letterSpacing: -0.5 },
  h2: { fontFamily: F.b, fontSize: 18, lineHeight: 25, letterSpacing: -0.2 },
  h3: { fontFamily: F.s, fontSize: 15, lineHeight: 21 },
  body: { fontFamily: F.r, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: F.m, fontSize: 13, lineHeight: 18 },
  tiny: { fontFamily: F.s, fontSize: 11.5, lineHeight: 16 },
} satisfies Record<string, TextStyle>
interface TProps { v?: keyof typeof VARIANTS; c?: string; center?: boolean; style?: StyleProp<TextStyle>; children?: ReactNode; lines?: number; selectable?: boolean }
export const T = ({ v = 'body', c = C.ink, center, style, children, lines, selectable }: TProps) => (
  <Text role={v === 'h1' || v === 'h2' ? 'heading' : undefined} numberOfLines={lines} selectable={selectable} style={[VARIANTS[v], { color: c }, center && { textAlign: 'center' }, style]}>{children}</Text>
)
export const Icon = ({ name, size = 22, color = C.ink }: { name: string; size?: number; color?: string }) => (
  <MaterialCommunityIcons name={(name in MaterialCommunityIcons.glyphMap ? name : 'flask') as keyof typeof MaterialCommunityIcons.glyphMap} size={size} color={color} />
)

// ───────────── Layout ─────────────

export const Row = ({ children, gap = 10, between, wrap, top, style }: { children: ReactNode; gap?: number; between?: boolean; wrap?: boolean; top?: boolean; style?: StyleProp<ViewStyle> }) => (
  <View style={[{ flexDirection: 'row', alignItems: top ? 'flex-start' : 'center', gap }, between && { justifyContent: 'space-between' }, wrap && { flexWrap: 'wrap' }, style]}>{children}</View>
)
export const Card = ({ children, onPress, style, label }: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; label?: string }) =>
  onPress
    ? <Pressable role="link" aria-label={label} onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.85 }]}>{children}</Pressable>
    : <View style={[s.card, style]}>{children}</View>
export const go = (path: string) => router.push(path as Href)
export const back = (fallback = '/') => (router.canGoBack() ? router.back() : router.replace(fallback as Href))

export const IconButton = ({ icon, label, onPress, badge, color = C.ink }: { icon: string; label: string; onPress: () => void; badge?: number; color?: string }) => (
  <Pressable role="button" aria-label={badge ? `${label}, ${badge}` : label} hitSlop={6} onPress={onPress} style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.6 }]}>
    <Icon name={icon} color={color} />
    {!!badge && <View style={s.badge}><Text style={{ color: C.white, fontFamily: F.b, fontSize: 10 }}>{badge > 9 ? '9+' : badge}</Text></View>}
  </Pressable>
)

/** Page shell: header, scrolling body, optional sticky footer. `tab` screens have no back button. */
export const Screen = ({ title, right, children, footer, tab, scroll = true, subtitle }: { title?: string; subtitle?: string; right?: ReactNode; children: ReactNode; footer?: ReactNode; tab?: boolean; scroll?: boolean }) => {
  const inset = useSafeAreaInsets()
  const [busy, setBusy] = useState(false)
  const onRefresh = async () => { setBusy(true); await queryClient.invalidateQueries().catch(() => {}); setBusy(false) }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      {title !== undefined && (
        <View style={[s.header, { paddingTop: inset.top + 10 }]}>
          {!tab && <IconButton icon="arrow-left" label="Go back" onPress={() => back()} />}
          <View style={{ flex: 1 }}>
            <T v={tab ? 'h1' : 'h2'} lines={1}>{title}</T>
            {subtitle && <T v="small" c={C.sub} lines={1}>{subtitle}</T>}
          </View>
          {right}
        </View>
      )}
      {scroll ? (
        <ScrollView
          style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
          contentContainerStyle={[s.body, title === undefined && { paddingTop: inset.top + 12 }, { paddingBottom: footer || tab ? 28 : inset.bottom + 32 }]}
          refreshControl={Platform.OS === 'web' ? undefined : <RefreshControl refreshing={busy} onRefresh={onRefresh} tintColor={C.brand} />}
        >{children}</ScrollView>
      ) : children}
      {footer && <View style={[s.footer, { paddingBottom: tab ? 12 : inset.bottom + 14 }]}>{footer}</View>}
    </KeyboardAvoidingView>
  )
}
export const Section = ({ title, action, onAction, children }: { title: string; action?: string; onAction?: () => void; children: ReactNode }) => (
  <View style={{ gap: 12, marginTop: 8 }}>
    <Row between><T v="h2">{title}</T>{action && <Link label={action} onPress={onAction!} />}</Row>
    {children}
  </View>
)
export const HScroll = ({ children, gap = 12 }: { children: ReactNode; gap?: number }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 18, gap, paddingVertical: 2 }}>{children}</ScrollView>
)
export const Divider = () => <View style={{ height: 1, backgroundColor: C.line }} />

// ───────────── Controls ─────────────

export const Button = ({ label, onPress, kind = 'primary', icon, disabled, small, style }: { label: string; onPress: () => unknown; kind?: 'primary' | 'soft' | 'outline' | 'danger'; icon?: string; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle> }) => {
  const [loading, setLoading] = useState(false)
  const fg = { primary: C.white, soft: C.brandDark, outline: C.ink, danger: C.danger }[kind]
  const press = async () => {
    if (loading) return
    const r = onPress()
    if (r instanceof Promise) { setLoading(true); try { await r } finally { setLoading(false) } }
  }
  return (
    <Pressable
      role="button" aria-disabled={disabled || loading} aria-busy={loading} disabled={disabled || loading} onPress={press}
      style={({ pressed }) => [
        s.btn, small && s.btnSm, { backgroundColor: { primary: C.brand, soft: C.brandSoft, outline: C.card, danger: '#FCE8E6' }[kind] },
        kind === 'outline' && { borderWidth: 1, borderColor: C.line }, (disabled || pressed) && { opacity: disabled ? 0.45 : 0.85 }, style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <>{icon && <Icon name={icon} size={small ? 17 : 20} color={fg} />}<T v="h3" c={fg} lines={1} style={small && { fontSize: 13 }}>{label}</T></>}
    </Pressable>
  )
}
export const Link = ({ label, onPress, color = C.brand }: { label: string; onPress: () => unknown; color?: string }) => (
  <Pressable role="button" hitSlop={10} onPress={() => void onPress()}><T v="small" c={color} style={{ fontFamily: F.b }}>{label}</T></Pressable>
)
export const Chip = ({ label, on, onPress, icon, disabled }: { label: string; on?: boolean; onPress?: () => void; icon?: string; disabled?: boolean }) => (
  <Pressable role="button" aria-pressed={!!on} aria-disabled={disabled} disabled={disabled || !onPress} onPress={onPress} style={[s.chip, on && { backgroundColor: C.brand, borderColor: C.brand }, disabled && { opacity: 0.4 }]}>
    {icon && <Icon name={icon} size={16} color={on ? C.white : C.sub} />}<T v="small" c={on ? C.white : C.ink}>{label}</T>
  </Pressable>
)
export const Chips = <K extends string | number>({ options, value, onChange, wrap }: { options: readonly (readonly [K, string])[]; value: K | null | undefined; onChange: (k: K) => void; wrap?: boolean }) => {
  const list = options.map(([k, l]) => <Chip key={k} label={l} on={k === value} onPress={() => onChange(k)} />)
  return wrap ? <Row wrap gap={8}>{list}</Row> : <HScroll gap={8}>{list}</HScroll>
}
export const Field = ({ label, error, hint, right, style, ...p }: TextInputProps & { label: string; error?: string; hint?: string; right?: ReactNode }) => {
  const [focus, setFocus] = useState(false)
  return (
    <View style={{ gap: 6 }}>
      <T v="small">{label}</T>
      <View style={[s.input, focus && { borderColor: C.brand }, !!error && { borderColor: C.danger }, p.multiline && { alignItems: 'flex-start' }]}>
        <TextInput
          aria-label={label} placeholderTextColor={C.faint} {...p} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          style={[s.inputText, p.multiline && { minHeight: 92, paddingTop: 13, textAlignVertical: 'top' }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object), style]}
        />
        {right}
      </View>
      {error ? <T v="small" c={C.danger}>{error}</T> : hint ? <T v="small" c={C.sub}>{hint}</T> : null}
    </View>
  )
}
export const Check = ({ label, body, on, onPress, radio, disabled }: { label: string; body?: string; on: boolean; onPress: () => unknown; radio?: boolean; disabled?: boolean }) => (
  <Pressable role={radio ? 'radio' : 'checkbox'} aria-label={label} aria-checked={on} aria-disabled={disabled} disabled={disabled} onPress={() => void onPress()} style={[{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 4 }, disabled && { opacity: 0.5 }]}>
    <Icon name={radio ? (on ? 'radiobox-marked' : 'radiobox-blank') : on ? 'checkbox-marked' : 'checkbox-blank-outline'} color={on ? C.brand : C.faint} />
    <View style={{ flex: 1 }}><T v="h3">{label}</T>{body && <T v="small" c={C.sub}>{body}</T>}</View>
  </Pressable>
)
export const ListRow = ({ icon, title, body, onPress, right, color = C.brand, danger }: { icon?: string; title: string; body?: string; onPress?: () => void; right?: ReactNode; color?: string; danger?: boolean }) => (
  <Pressable role={onPress ? 'link' : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 11 }, pressed && { opacity: 0.6 }]}>
    {icon && <IconTile icon={icon} color={danger ? C.danger : color} />}
    <View style={{ flex: 1 }}><T v="h3" c={danger ? C.danger : C.ink}>{title}</T>{!!body && <T v="small" c={C.sub}>{body}</T>}</View>
    {right ?? (onPress && <Icon name="chevron-right" color={C.faint} />)}
  </Pressable>
)
export const IconTile = ({ icon, color = C.brand, size = 42 }: { icon: string; color?: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: `${color}17`, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} color={color} size={size * 0.52} /></View>
)

// ───────────── Status & notes ─────────────

export const Pill = ({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: string }) => (
  <View style={[s.pill, { backgroundColor: TONE[tone].bg }]}>{icon && <Icon name={icon} size={13} color={TONE[tone].fg} />}<T v="tiny" c={TONE[tone].fg}>{label}</T></View>
)
export const Note = ({ children, tone = 'info', icon = 'information-outline' }: { children: ReactNode; tone?: Tone; icon?: string }) => (
  <View style={[s.note, { backgroundColor: TONE[tone].bg }]}><Icon name={icon} size={19} color={TONE[tone].fg} /><T v="small" c={TONE[tone].fg} style={{ flex: 1 }}>{children}</T></View>
)
export const DemoNote = ({ text = DEMO_DATA_LABEL }: { text?: string }) => <Note tone="warning" icon="flask-outline">{text}</Note>
export const Disclaimer = () => <T v="small" c={C.sub}>{MEDICAL_DISCLAIMER}</T>
export const Hero = ({ theme = 'teal', children, style }: { theme?: string; children: ReactNode; style?: StyleProp<ViewStyle> }) => (
  <LinearGradient colors={THEMES[theme] ?? THEMES.teal!} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: R.lg, padding: 20, gap: 10 }, style]}>{children}</LinearGradient>
)

export const Empty = ({ icon = 'magnify', title, body, action, onAction }: { icon?: string; title: string; body?: string; action?: string; onAction?: () => void }) => (
  <View style={{ alignItems: 'center', gap: 10, paddingVertical: 40, paddingHorizontal: 20 }}>
    <IconTile icon={icon} size={68} /><T v="h2" center>{title}</T>{body && <T c={C.sub} center>{body}</T>}
    {action && <Button small label={action} onPress={onAction!} style={{ marginTop: 6 }} />}
  </View>
)
export const Failed = ({ error, retry }: { error: unknown; retry: () => unknown }) => (
  <View role="alert" style={{ alignItems: 'center', gap: 10, paddingVertical: 40 }}>
    <IconTile icon={error instanceof ApiError && error.status === 0 ? 'wifi-off' : 'alert-circle-outline'} color={C.danger} size={68} />
    <T v="h2" center>That did not load</T><T c={C.sub} center>{errorText(error)}</T>
    <Button small kind="soft" label="Try again" icon="refresh" onPress={() => void retry()} />
  </View>
)
export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <View aria-label="Loading" aria-busy style={{ gap: 12 }}>{Array.from({ length: rows }, (_, i) => <View key={i} style={{ height: i ? 86 : 130, borderRadius: R.lg, backgroundColor: '#E4EDEB' }} />)}</View>
)

// ───────────── Data ─────────────

export const useGet = <D,>(path: string | null, every?: number) => useQuery<D>({ queryKey: [path], queryFn: () => api.get<D>(path!), enabled: !!path, refetchInterval: every })
/** Renders the loading, error and empty states so no screen can forget one. */
export const Q = <D,>({ q, children, empty, rows }: { q: UseQueryResult<D>; children: (d: D) => ReactNode; empty?: ReactNode; rows?: number }) => {
  if (q.data !== undefined) return <>{empty && Array.isArray(q.data) && !q.data.length ? empty : children(q.data)}</>
  return q.isError ? <Failed error={q.error} retry={q.refetch} /> : <Skeleton rows={rows} />
}
/** Runs a change, refreshes what is on screen, and reports failure. Resolves to undefined when it failed. */
export const act = async <D,>(fn: () => Promise<D>, done?: string): Promise<NonNullable<D> | undefined> => {
  try {
    const r = await fn()
    if (done) toast(done)
    void queryClient.invalidateQueries()
    return (r ?? true) as NonNullable<D>
  } catch (e) { toast(errorText(e), 'danger') }
}

interface SafeParser { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: { issues: { path: PropertyKey[]; message: string }[] } } }
const friendly = (m: string) => (/^(Too small|Invalid input|Invalid option|Invalid ISO)/.test(m) ? 'Please fill this in' : /^Too big/.test(m) ? 'This is too long' : m)
/** Small form helper: shared zod schema first, then field errors from the server. */
export const useForm = <V extends Record<string, any>>(initial: V) => {
  const [v, setV] = useState<V>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof V>(k: K, x: V[K]) => { setV((p) => ({ ...p, [k]: x })); setErrors(({ [k as string]: _, ...rest }) => rest) }
  const collect = (list: { path: string; message: string }[]) => setErrors(Object.fromEntries(list.map((i) => [i.path.split('.')[0] || 'form', i.message])))
  const submit = async <D,>(schema: SafeParser, body: unknown, fn: (data: any) => Promise<D>, done?: string): Promise<NonNullable<D> | undefined> => {
    const r = schema.safeParse(body)
    if (!r.success) {
      const list = r.error!.issues.map((i) => ({ path: i.path.map(String).join('.'), message: friendly(i.message) }))
      collect(list)
      const other = list.find((i) => !(i.path.split('.')[0]! in v))
      toast(other?.message ?? 'Please check the highlighted fields', 'danger')
      return
    }
    setErrors({})
    return act(async () => { try { return await fn(r.data) } catch (e) { if (e instanceof ApiError) collect(e.details); throw e } }, done)
  }
  const bind = (k: keyof V & string) => ({ value: v[k] as string, onChangeText: (x: string) => set(k, x as V[typeof k]), error: errors[k] })
  return { v, set, setV, errors, submit, bind }
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 16, gap: 10, ...shadow },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingBottom: 10, backgroundColor: C.bg },
  body: { paddingHorizontal: 18, paddingTop: 8, gap: 16, width: '100%', maxWidth: WIDTH, alignSelf: 'center' },
  footer: { backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 18, paddingTop: 12, gap: 8 },
  iconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 3, right: 3, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, backgroundColor: C.coral, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 52, borderRadius: R.md, paddingHorizontal: 18, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  btnSm: { minHeight: 42, paddingHorizontal: 14, borderRadius: 12 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: R.full, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: C.line, borderRadius: R.md, backgroundColor: C.card, paddingRight: 8 },
  inputText: { flex: 1, minWidth: 0, minHeight: 50, paddingHorizontal: 14, fontFamily: F.m, fontSize: 16, color: C.ink },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: R.full, paddingHorizontal: 9, paddingVertical: 4 },
  note: { flexDirection: 'row', gap: 10, borderRadius: R.md, padding: 12 },
})
