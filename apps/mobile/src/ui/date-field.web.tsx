import { View } from 'react-native'
import { C, F, R } from '@/lib/theme'
import type { DateFieldProps } from './date-field'
import { T } from './index'

export const DateField = ({ label, value, onChange, error, max, min }: DateFieldProps) => (
  <View style={{ gap: 6 }}>
    <T v="small">{label}</T>
    <input type="date" aria-label={label} value={value} max={max} min={min} onChange={(e) => onChange(e.target.value)} style={{ minHeight: 50, border: `1.5px solid ${error ? C.danger : C.line}`, borderRadius: R.md, background: C.card, padding: '0 14px', fontFamily: F.m, fontSize: 16, color: C.ink }} />
    {error && <T v="small" c={C.danger}>{error}</T>}
  </View>
)
