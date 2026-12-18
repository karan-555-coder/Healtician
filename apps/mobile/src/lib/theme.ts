import { Platform, type ViewStyle } from 'react-native'
import type { Tone } from '@glocal-health/shared'

export const C = {
  brand: '#0B7A75', brandDark: '#075E5A', brandSoft: '#E0F1EF', ink: '#10302E', sub: '#4C6664', faint: '#6F8785',
  line: '#D9E6E4', bg: '#F3F7F6', card: '#FFFFFF', white: '#FFFFFF', coral: '#C9533A',
  danger: '#B3261E', success: '#17703B', warning: '#8A5300', info: '#0B5F8A',
} as const

export const TONE: Record<Tone, { fg: string; bg: string }> = {
  neutral: { fg: C.sub, bg: '#EAF1F0' }, info: { fg: C.info, bg: '#E2F0F8' }, success: { fg: C.success, bg: '#E1F3E8' },
  warning: { fg: '#6B4200', bg: '#FFF1D6' }, danger: { fg: C.danger, bg: '#FCE8E6' },
}
/** Offer and article themes set by the admin. */
export const THEMES: Record<string, readonly [string, string]> = {
  teal: ['#0B7A75', '#075450'], coral: ['#C9533A', '#93331F'], indigo: ['#4C56B8', '#2F3782'], amber: ['#95600A', '#6A4203'],
}
export const F = { r: 'PlusJakartaSans_400Regular', m: 'PlusJakartaSans_500Medium', s: 'PlusJakartaSans_600SemiBold', b: 'PlusJakartaSans_700Bold', x: 'PlusJakartaSans_800ExtraBold' } as const
export const R = { sm: 10, md: 14, lg: 20, full: 999 } as const
export const shadow = Platform.select<ViewStyle>({ web: { boxShadow: '0 1px 2px rgba(16,48,46,.05), 0 6px 18px rgba(16,48,46,.05)' } as ViewStyle, default: { shadowColor: '#10302E', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 } })!
export const WIDTH = 560
