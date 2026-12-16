import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { api } from '@/lib/api'
import { fmtWhen, title } from '@/lib/format'
import { C, R } from '@/lib/theme'
import type { Ticket } from '@/lib/types'
import { Button, Field, Pill, Q, Screen, T, act, useGet } from '@/ui'

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useGet<Ticket>(`/tickets/${id}`, 10_000)
  const [text, setText] = useState('')
  const send = async () => { if (await act(() => api.post(`/tickets/${id}/messages`, { message: text.trim() }))) setText('') }
  return (
    <Screen title={q.data?.subject ?? 'Support'} subtitle={q.data?.code} right={q.data && <Pill label={title(q.data.status)} />}
      footer={q.data && <><Field label={q.data.status === 'RESOLVED' ? 'Reply to reopen' : 'Reply'} value={text} onChangeText={setText} maxLength={2000} onSubmitEditing={() => text.trim() && void send()} /><Button label="Send" disabled={!text.trim()} onPress={send} /></>}>
      <Q q={q}>{(t) => t.messages.map((m) => (
        <View key={m.id} style={{ alignSelf: m.fromStaff ? 'flex-start' : 'flex-end', maxWidth: '85%', backgroundColor: m.fromStaff ? C.card : C.brandSoft, borderRadius: R.lg, padding: 13, gap: 4 }}>
          <T v="tiny" c={C.sub}>{m.fromStaff ? 'Support team' : 'You'} · {fmtWhen(m.createdAt)}</T><T selectable>{m.body}</T>
        </View>
      ))}</Q>
    </Screen>
  )
}
