import { View } from 'react-native'
import { formatMoney } from '@glocal-health/shared'
import { fmtWhen, title } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Payment } from '@/lib/types'
import { Card, Pill, Row, T } from './index'

export const PaymentRow = ({ p, what }: { p: Payment; what?: string }) => (
  <Card>
    <Row between top>
      <View style={{ flex: 1 }}><T v="h3">{what ?? (p.provider === 'CASH' ? 'Paid in cash' : 'Online payment')}</T><T v="small" c={C.sub}>{fmtWhen(p.createdAt)}</T></View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}><T v="h3">{formatMoney(p.amount)}</T><Pill label={title(p.status)} tone={p.status === 'PAID' ? 'success' : p.status === 'FAILED' ? 'danger' : 'neutral'} /></View>
    </Row>
    {p.provider === 'SANDBOX' && <Pill icon="flask-outline" tone="warning" label="Test payment, no money moved" />}
    {p.failureReason && <T v="small" c={C.danger}>{p.failureReason}</T>}
    {p.refunds?.map((r) => <T key={r.id} v="small" c={C.sub}>Refund of {formatMoney(r.amount)}: {title(r.status)}</T>)}
  </Card>
)
