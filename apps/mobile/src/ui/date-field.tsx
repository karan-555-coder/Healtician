import DateTimePicker from '@react-native-community/datetimepicker'
import { useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { fmtDay } from '@/lib/format'
import { C, R } from '@/lib/theme'
import { Button, Icon, T } from './index'

export interface DateFieldProps { label: string; value: string; onChange: (v: string) => void; error?: string; max?: string; min?: string }
const local = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y!, m! - 1, d!) }
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const DateField = ({ label, value, onChange, error, max, min }: DateFieldProps) => {
  const [open, setOpen] = useState(false)
  const ios = Platform.OS === 'ios'
  return (
    <View style={{ gap: 6 }}>
      <T v="small">{label}</T>
      <Pressable role="button" aria-label={`${label}, ${value ? fmtDay(value) : 'not set'}`} onPress={() => setOpen(!open)} style={{ minHeight: 52, borderWidth: 1.5, borderColor: error ? C.danger : C.line, borderRadius: R.md, backgroundColor: C.card, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T c={value ? C.ink : C.faint}>{value ? fmtDay(value) : 'Choose a date'}</T><Icon name="calendar" color={C.sub} />
      </Pressable>
      {open && (
        <DateTimePicker
          mode="date" display={ios ? 'spinner' : 'default'} value={local(value || '1990-01-01')} maximumDate={max ? local(max) : undefined} minimumDate={min ? local(min) : undefined}
          onChange={(_, d) => { if (!ios) setOpen(false); if (d) onChange(key(d)) }}
        />
      )}
      {open && ios && <Button small kind="soft" label="Done" onPress={() => setOpen(false)} />}
      {error && <T v="small" c={C.danger}>{error}</T>}
    </View>
  )
}
