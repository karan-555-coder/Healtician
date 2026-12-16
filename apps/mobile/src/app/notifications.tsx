import { View } from 'react-native'
import { api } from '@/lib/api'
import { ago } from '@/lib/format'
import { C } from '@/lib/theme'
import { Card, Empty, Icon, Link, Q, Row, Screen, T, act, go, useGet } from '@/ui'

interface N { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }
const ICON: Record<string, string> = { BOOKING: 'calendar-check-outline', CONSULTATION: 'doctor', OFFER: 'ticket-percent-outline', FAMILY: 'account-group-outline', REMINDER: 'bell-ring-outline', ASSIGNMENT: 'clipboard-text-outline', PAYMENT: 'credit-card-outline', REPORT: 'file-document-outline' }
export default function Notifications() {
  const q = useGet<{ items: N[] }>('/notifications?limit=50')
  const open = (n: N) => { if (!n.readAt) void act(() => api.post('/notifications/read', { ids: [n.id] })); if (n.link) go(n.link) }
  return (
    <Screen title="Notifications" right={q.data?.items.some((n) => !n.readAt) && <Link label="Mark all read" onPress={() => act(() => api.post('/notifications/read'))} />}>
      <Q q={q}>{({ items }) => items.length ? items.map((n) => <Card key={n.id} onPress={() => open(n)} label={`${n.readAt ? '' : 'Unread. '}${n.title}`} style={n.readAt ? { opacity: 0.75 } : { borderLeftWidth: 4, borderLeftColor: C.brand }}><Row top gap={12}><Icon name={ICON[n.type] ?? 'bell-outline'} color={C.brand} /><View style={{ flex: 1 }}><T v="h3">{n.title}</T><T v="small" c={C.sub}>{n.body}</T><T v="tiny" c={C.faint}>{ago(n.createdAt)}</T></View></Row></Card>) : <Empty icon="bell-outline" title="You are all caught up" />}</Q>
    </Screen>
  )
}
