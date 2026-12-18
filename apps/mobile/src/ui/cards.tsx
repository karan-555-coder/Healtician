import { useEffect, useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_TONE, discountPercent, formatMoney } from '@glocal-health/shared'
import { qs } from '@/lib/api'
import { fmtSlot, fmtTime, nextDays, plural } from '@/lib/format'
import { useCart, useWho } from '@/lib/store'
import { C, F, R } from '@/lib/theme'
import type { Access, ArticleCard, BookingRow, Family, Item, Me, Member, Slot } from '@/lib/types'
import { toast } from './dialog'
import { Button, Card, Chip, Empty, HScroll, Hero, Icon, IconTile, Pill, Q, Row, T, go, useGet } from './index'

export const useMe = () => useGet<Me>('/me')

/** People this account may act for, and who is selected now. */
export const usePeople = (need: keyof Access) => {
  const q = useGet<Family>('/family'), { id, set } = useWho()
  const people = useMemo(() => (q.data?.members ?? []).filter((m) => m.access[need]), [q.data, need])
  const who = people.find((m) => m.id === id) ?? people.find((m) => m.relation === 'SELF' && m.isOwner) ?? people[0]
  return { q, people, who, select: set }
}
export const firstName = (m: Member) => (m.isOwner && m.relation === 'SELF' ? 'You' : m.fullName.split(' ')[0]!)
export const PeopleBar = ({ people, who, select }: { people: Member[]; who?: Member; select: (id: string) => void }) =>
  people.length < 2 ? null : <HScroll gap={8}>{people.map((m) => <Chip key={m.id} icon="account" label={firstName(m)} on={m.id === who?.id} onPress={() => select(m.id)} />)}</HScroll>

export const Price = ({ price, mrp, big }: { price: number; mrp: number; big?: boolean }) => {
  const off = discountPercent(mrp, price)
  return (
    <Row gap={7}>
      <T v={big ? 'h1' : 'h3'} style={{ fontFamily: F.x }}>{formatMoney(price)}</T>
      {off > 0 && <><T v="small" c={C.faint} style={{ textDecorationLine: 'line-through' }}>{formatMoney(mrp)}</T><T v="tiny" c={C.success}>{off}% off</T></>}
    </Row>
  )
}

export const useAdd = () => {
  const me = useMe().data, { items, add, remove } = useCart()
  return {
    has: (id: string) => items.some((i) => i.id === id),
    toggle: (i: Pick<Item, 'id' | 'kind' | 'slug' | 'name'>) => {
      if (items.some((x) => x.id === i.id)) return remove(i.id)
      if (!me?.selfMemberId) return
      add({ kind: i.kind, id: i.id, slug: i.slug, name: i.name }, me.selfMemberId)
      toast(`${i.name} added to your cart`)
    },
  }
}
export const openItem = (i: { kind: string; slug: string }) => go(`/${i.kind === 'TEST' ? 'test' : 'package'}/${i.slug}`)
export const ItemCard = ({ i, width, compare }: { i: Item; width?: number; compare?: { on: boolean; toggle: () => void } }) => {
  const cart = useAdd(), on = cart.has(i.id)
  const about = [i.tagline, i.parameterCount ? plural(i.parameterCount, 'value') : ''].filter(Boolean).join(' · ') || i.category.name
  return (
    <Card style={width ? { width, justifyContent: 'space-between' } : undefined}>
      <Pressable role="link" aria-label={i.name} onPress={() => openItem(i)} style={{ gap: 10 }}>
        <Row top gap={12}>
          <IconTile icon={i.category.icon} color={i.category.color} />
          <View style={{ flex: 1, gap: 3 }}><T v="h3" lines={2}>{i.name}</T><T v="small" c={C.sub} lines={2}>{about}</T></View>
          {i.badge && <Pill label={i.badge} tone="warning" />}
        </Row>
        <Row gap={6} wrap><Pill icon="clock-outline" label={`Report in ${i.turnaroundHours} h`} /><Pill icon="food-off-outline" label={i.fastingHours ? `Fast ${i.fastingHours} h` : 'No fasting'} /></Row>
      </Pressable>
      <Row between wrap>
        <Price price={i.discountedPrice} mrp={i.price} />
        <Row gap={8}>
          {compare && <Button small kind="outline" icon={compare.on ? 'checkbox-marked' : 'checkbox-blank-outline'} label="Compare" onPress={compare.toggle} />}
          {i.modality
            ? <Button small kind="soft" label="View" onPress={() => openItem(i)} />
            : <Button small kind={on ? 'outline' : 'soft'} icon={on ? 'check' : 'plus'} label={on ? 'Added' : 'Add'} onPress={() => cart.toggle(i)} />}
        </Row>
      </Row>
    </Card>
  )
}
export const useCartBar = () => {
  const n = useCart((s) => s.items.length)
  return n ? <Button icon="cart-outline" label={`View cart · ${plural(n, 'item')}`} onPress={() => go('/cart')} /> : undefined
}

export const BookingCard = ({ b }: { b: BookingRow }) => (
  <Card onPress={() => go(`/booking/${b.id}`)} label={`Booking ${b.code}`}>
    <Row between top>
      <View style={{ flex: 1 }}><T v="h3" lines={2}>{b.items.map((i) => i.name).join(', ')}</T><T v="small" c={C.sub}>{[...new Set(b.items.map((i) => i.member.fullName))].join(', ')}</T></View>
      <Pill label={BOOKING_STATUS_LABELS[b.status]} tone={BOOKING_STATUS_TONE[b.status]} />
    </Row>
    <Row gap={6}><Icon name={b.type === 'HOME_COLLECTION' ? 'home-outline' : 'hospital-building'} size={17} color={C.sub} /><T v="small" c={C.sub} style={{ flex: 1 }}>{fmtSlot(b.scheduledStart, b.scheduledEnd)}</T></Row>
    <Row between><T v="small" c={C.sub}>{b.code}</T><T v="h3">{formatMoney(b.total)}</T></Row>
  </Card>
)
export const ArticleTile = ({ a, width }: { a: ArticleCard; width?: number }) => (
  <Card onPress={() => go(`/article/${a.slug}`)} label={a.title} style={[{ padding: 0, overflow: 'hidden' }, width ? { width } : null]}>
    <Hero theme={a.theme} style={{ borderRadius: 0, paddingVertical: 18 }}><Row between><Icon name={a.icon} size={32} color={C.white} /><T v="tiny" c={C.white}>{a.readMinutes} min read</T></Row></Hero>
    <View style={{ padding: 14, paddingTop: 4, gap: 4 }}><T v="tiny" c={C.brand}>{a.category.name}</T><T v="h3" lines={2}>{a.title}</T><T v="small" c={C.sub} lines={2}>{a.summary}</T></View>
  </Card>
)

// ───────────── Times ─────────────

export const DayStrip = ({ day, onDay, days = 10 }: { day: string; onDay: (k: string) => void; days?: number }) => (
  <HScroll gap={8}>
    {nextDays(days).map((d) => {
      const on = d.key === day, c = on ? C.white : C.sub
      return (
        <Pressable key={d.key} role="button" aria-pressed={on} aria-label={`${d.dow} ${d.day} ${d.mon}`} onPress={() => onDay(d.key)} style={{ width: 62, paddingVertical: 10, alignItems: 'center', borderRadius: R.md, backgroundColor: on ? C.brand : C.card, borderWidth: 1, borderColor: on ? C.brand : C.line }}>
          <T v="tiny" c={c}>{d.dow}</T><T v="h3" c={on ? C.white : C.ink} style={{ fontSize: 18, lineHeight: 25 }}>{d.day}</T><T v="tiny" c={c}>{d.mon}</T>
        </Pressable>
      )
    })}
  </HScroll>
)
/** Free hourly slots for a pincode (home visit) or a centre. */
export const SlotPicker = ({ day, onDay, value, onPick, pincode, laboratoryId }: { day: string; onDay: (k: string) => void; value: string | null; onPick: (s: Slot | null) => void; pincode?: string; laboratoryId?: string }) => {
  const q = useGet<Slot[]>(pincode || laboratoryId ? `/catalog/slots${qs({ date: day, pincode, laboratoryId })}` : null)
  const gone = !!value && !!q.data && !q.data.some((s) => s.id === value && s.available)
  useEffect(() => { if (gone) onPick(null) }, [gone]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ gap: 12 }}>
      <DayStrip day={day} onDay={(k) => { onPick(null); onDay(k) }} />
      <Q q={q} rows={1}>{(list) => {
        const open = list.filter((s) => s.available)
        return open.length
          ? <Row wrap gap={8}>{open.map((s) => <Chip key={s.id} label={`${fmtTime(s.startAt)}${s.left === 1 ? ' · last one' : ''}`} on={s.id === value} onPress={() => onPick(s)} />)}</Row>
          : <Empty icon="calendar-remove" title="No times left" body="Please try another day." />
      }}</Q>
    </View>
  )
}
export const Stars = ({ value, onChange }: { value: number; onChange?: (n: number) => void }) => (
  <Row gap={4}>{[1, 2, 3, 4, 5].map((n) => (
    <Pressable key={n} role="button" aria-label={plural(n, 'star')} aria-pressed={n <= value} disabled={!onChange} onPress={() => onChange?.(n)} hitSlop={4}><Icon name={n <= value ? 'star' : 'star-outline'} size={34} color="#B87900" /></Pressable>
  ))}</Row>
)
