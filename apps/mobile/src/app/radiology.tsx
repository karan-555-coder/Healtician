import { router, useLocalSearchParams } from 'expo-router'
import { MODALITIES, type ModalityKey } from '@glocal-health/shared'
import { C } from '@/lib/theme'
import { Chips, Screen, T } from '@/ui'
import { Results, useSearch } from './search'

export default function Radiology() {
  const p = useLocalSearchParams<{ modality?: string }>(), m = (p.modality && p.modality in MODALITIES ? p.modality : 'XRAY') as ModalityKey
  const q = useSearch({ modality: m })
  return (
    <Screen title="Scans and imaging">
      <T c={C.sub}>Pick a scan, choose a partner centre near you, and go at the time you booked.</T>
      <Chips wrap options={Object.entries(MODALITIES) as [ModalityKey, string][]} value={m} onChange={(x) => router.setParams({ modality: x })} />
      <Results q={q} />
    </Screen>
  )
}
