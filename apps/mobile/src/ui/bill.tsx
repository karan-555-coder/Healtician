import { formatMoney } from '@glocal-health/shared'
import { C } from '@/lib/theme'
import { Card, Divider, Row, T } from './index'

interface Totals { subtotal: number; itemDiscount: number; planDiscount: number; couponDiscount: number; collectionFee: number; printFee: number; tax: number; total: number }
export const Bill = ({ b, home, plan, coupon }: { b: Totals; home: boolean; plan?: string | null; coupon?: string | null }) => {
  const rows: [string, number, boolean?][] = [['Full price', b.subtotal], ['Discount', -b.itemDiscount], [`${plan ?? 'Member'} saving`, -b.planDiscount], [`Coupon${coupon ? ` ${coupon}` : ''}`, -b.couponDiscount], ['Printed report', b.printFee], ['Tax', b.tax]]
  return (
    <Card>
      {rows.filter(([, v]) => v).map(([k, v]) => <Row key={k} between><T v="small" c={C.sub}>{k}</T><T v="small" c={v < 0 ? C.success : C.ink}>{formatMoney(v)}</T></Row>)}
      {home && <Row between><T v="small" c={C.sub}>Home collection</T><T v="small" c={b.collectionFee ? C.ink : C.success}>{b.collectionFee ? formatMoney(b.collectionFee) : 'Free'}</T></Row>}
      <Divider /><Row between><T v="h2">To pay</T><T v="h2">{formatMoney(b.total)}</T></Row>
    </Card>
  )
}
