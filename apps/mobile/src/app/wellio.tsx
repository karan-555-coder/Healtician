import { useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, View, type ScrollViewInstance } from 'react-native'
import { BRAND } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { ago } from '@/lib/format'
import { openUrl } from '@/lib/pay'
import { C, R } from '@/lib/theme'
import { Button, Card, Chip, Disclaimer, Field, IconButton, Link, Pill, Q, Row, Screen, Section, T, act, go, useGet } from '@/ui'
import { PeopleBar, usePeople } from '@/ui/cards'
import { confirm } from '@/ui/dialog'

interface Msg { id: string; role: 'USER' | 'ASSISTANT'; content: string; actions: { label: string; link: string }[] | null; engine: string | null }
interface Home { engine: 'ai' | 'rules'; suggestions: string[]; conversations: { id: string; title: string; updatedAt: string; member: { fullName: string } | null }[] }
export default function Wellio() {
  const home = useGet<Home>('/wellio'), p = usePeople('canViewReports'), scroll = useRef<ScrollViewInstance>(null)
  const [id, setId] = useState<string | null>(null), [msgs, setMsgs] = useState<Msg[]>([]), [text, setText] = useState(''), [busy, setBusy] = useState(false)
  const send = async (t: string) => {
    const message = t.trim()
    if (!message || busy) return
    const mine: Msg = { id: `local-${msgs.length}`, role: 'USER', content: message, actions: null, engine: null }
    setText(''); setBusy(true); setMsgs((m) => [...m, mine])
    const r = await act(() => api.post<{ conversationId: string; message: Msg }>('/wellio', { message, conversationId: id ?? undefined, memberId: id ? undefined : p.who?.id }))
    if (r) { setId(r.conversationId); setMsgs((m) => [...m, r.message]) } else { setMsgs((m) => m.filter((x) => x !== mine)); setText(message) }
    setBusy(false)
  }
  const open = async (cid: string) => { const c = await act(() => api.get<{ messages: Msg[] }>(`/wellio/${cid}`)); if (c) { setId(cid); setMsgs(c.messages) } }
  return (
    <Screen title={BRAND.assistant} scroll={false} right={msgs.length > 0 && <IconButton icon="message-plus-outline" label="New chat" onPress={() => { setId(null); setMsgs([]) }} />}
      footer={<Row style={{ alignItems: 'flex-end' }}><View style={{ flex: 1 }}><Field label="Your question" value={text} onChangeText={setText} maxLength={2000} onSubmitEditing={() => void send(text)} submitBehavior="submit" /></View><Button label="Send" disabled={!text.trim() || busy} onPress={() => send(text)} /></Row>}>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 18, gap: 12 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => msgs.length && scroll.current?.scrollToEnd({ animated: true })}>
        {!msgs.length ? <Q q={home}>{(h) => (
          <><T v="h1">What would you like to know?</T><Row><Pill icon={h.engine === 'ai' ? 'creation' : 'cog-outline'} label={h.engine === 'ai' ? 'AI assistant' : 'Guided answers, no AI connected'} /></Row><Disclaimer /><PeopleBar {...p} /><Row wrap gap={8}>{h.suggestions.map((s) => <Chip key={s} label={s} onPress={() => void send(s)} />)}</Row>
            {h.conversations.length > 0 && <Section title="Earlier chats">{h.conversations.map((c) => <Card key={c.id}><T v="h3" lines={1}>{c.title}</T><Row between><T v="small" c={C.sub}>{ago(c.updatedAt)}{c.member ? ` · ${c.member.fullName}` : ''}</T><Row gap={18}><Link label="Open" onPress={() => open(c.id)} /><Link label="Delete" color={C.danger} onPress={async () => { if (await confirm({ title: 'Delete this chat?', action: 'Delete', danger: true })) await act(() => api.del(`/wellio/${c.id}`)) }} /></Row></Row></Card>)}</Section>}</>
        )}</Q> : msgs.map((m) => (
          <View key={m.id} style={{ alignSelf: m.role === 'USER' ? 'flex-end' : 'flex-start', maxWidth: '88%', gap: 8 }}>
            <View style={{ backgroundColor: m.engine === 'safety' ? '#FCE8E6' : m.role === 'USER' ? C.brand : C.card, borderRadius: R.lg, padding: 14 }}><T c={m.engine === 'safety' ? C.danger : m.role === 'USER' ? C.white : C.ink} selectable>{m.content}</T></View>
            {!!m.actions?.length && <Row wrap gap={8}>{m.actions.map((a) => <Button key={a.link} small kind="soft" label={a.label} onPress={() => (a.link.startsWith('tel:') ? act(() => openUrl(a.link)) : go(a.link))} />)}</Row>}
          </View>
        ))}
        {busy && <ActivityIndicator aria-label="Thinking" color={C.brand} style={{ alignSelf: 'flex-start' }} />}{msgs.length > 0 && <Disclaimer />}
      </ScrollView>
    </Screen>
  )
}
