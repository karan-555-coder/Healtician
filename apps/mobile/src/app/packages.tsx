import { api } from '@/lib/api'
import { useCompare } from '@/lib/store'
import { C } from '@/lib/theme'
import { Button, IconButton, Screen, T, act, go } from '@/ui'
import { useCartBar } from '@/ui/cards'
import { confirm } from '@/ui/dialog'
import { Results, useSearch } from './search'

export default function Packages() {
  const c = useCompare(), q = useSearch({ kind: 'PACKAGE' }), cart = useCartBar()
  const callMe = async () => {
    if (!(await confirm({ title: 'Shall we call you to book?', body: 'We call your registered number and help you choose.', action: 'Call me' }))) return
    const t = await act(() => api.post<{ id: string }>('/tickets', { subject: 'Please call me to book a test', category: 'BOOKING', message: 'I would like to book by phone. Please call my registered number.' }), 'We will call you')
    if (t) go(`/support/${t.id}`)
  }
  return (
    <Screen title="Health packages" right={<IconButton icon="magnify" label="Search" onPress={() => go('/search?kind=PACKAGE')} />}
      footer={c.ids.length >= 2 ? <><Button icon="compare-horizontal" label={`Compare ${c.ids.length} packages`} onPress={() => go('/compare')} /><Button small kind="outline" label="Clear" onPress={c.clear} /></> : cart}>
      <T c={C.sub}>One home visit, many answers. Tick two or three to compare what they cover.</T>
      <Button small kind="outline" icon="phone-in-talk-outline" label="Book by phone: ask for a call" onPress={callMe} />
      <Results q={q} compare={c} />
    </Screen>
  )
}
