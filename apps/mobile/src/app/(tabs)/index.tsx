import { Pressable, View } from 'react-native'
import { BRAND, MODALITIES, formatMoney, type ModalityKey } from '@glocal-health/shared'
import { plural } from '@/lib/format'
import { C, R } from '@/lib/theme'
import type { ArticleCard, BookingRow, Category, Doctor, Item, Offer, Score } from '@/lib/types'
import { Button, Card, HScroll, Hero, Icon, IconButton, IconTile, Q, Row, Screen, Section, T, go, useGet } from '@/ui'
import { ArticleTile, BookingCard, ItemCard, useCartBar, useMe } from '@/ui/cards'
import { Ring } from '@/ui/charts'

interface Home { offers: Offer[]; categories: Category[]; packages: Item[]; tests: Item[]; scans: { modality: ModalityKey; from: number }[]; articles: ArticleCard[]; doctors: Doctor[] }
const SCAN_ICON: Record<ModalityKey, string> = { XRAY: 'radiology-box-outline', MRI: 'brain', CT: 'rotate-3d-variant', ULTRASOUND: 'waveform' }
const QUICK = [['Reports', 'file-document-outline', '/reports'], ['Scans', 'radiology-box-outline', '/radiology'], ['Prescription', 'file-upload-outline', '/prescriptions'], ['Family', 'account-group-outline', '/family']] as const

export default function HomeScreen() {
  const me = useMe().data, q = useGet<Home>('/catalog/home')
  const active = useGet<{ items: BookingRow[] }>('/bookings?scope=active&limit=1').data?.items[0]
  const score = useGet<Score>(me?.selfMemberId ? `/health/${me.selfMemberId}/score` : null).data
  return (
    <Screen footer={useCartBar()} tab>
      <Row between>
        <View style={{ flex: 1 }}><T v="small" c={C.sub}>{me?.profile?.city ?? BRAND.name}</T><T v="h1" lines={1}>Hello, {me?.profile?.fullName.split(' ')[0] ?? 'there'}</T></View>
        <IconButton icon="bell-outline" label="Notifications" badge={me?.unread} onPress={() => go('/notifications')} />
      </Row>
      <Pressable role="link" aria-label="Search tests, packages and scans" onPress={() => go('/search')} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: C.card, borderRadius: R.md, borderWidth: 1, borderColor: C.line, padding: 15 }}>
        <Icon name="magnify" color={C.sub} /><T c={C.faint}>Search tests, packages and scans</T>
      </Pressable>
      {active && <Section title="Coming up" action="All bookings" onAction={() => go('/bookings')}><BookingCard b={active} /></Section>}
      <Row gap={8}>
        {QUICK.map(([label, icon, to]) => <Pressable key={to} role="link" aria-label={label} onPress={() => go(to)} style={{ flex: 1, alignItems: 'center', gap: 6 }}><IconTile icon={icon} size={54} /><T v="tiny" center lines={1}>{label}</T></Pressable>)}
      </Row>
      <Q q={q} rows={4}>{(d) => (
        <>
          {d.offers.length > 0 && <HScroll>{d.offers.map((o) => (
            <Hero key={o.id} theme={o.theme} style={{ width: 290, justifyContent: 'space-between' }}>
              <View style={{ gap: 6 }}><T v="h2" c={C.white}>{o.title}</T><T v="small" c={C.white}>{o.subtitle}</T>{o.couponCode && <T v="tiny" c={C.white}>Use code {o.couponCode}</T>}</View>
              <Button small kind="outline" label={o.ctaLabel} onPress={() => go(o.link)} style={{ alignSelf: 'flex-start' }} />
            </Hero>
          ))}</HScroll>}
          <Section title="Browse by need">
            <Row wrap gap={0} top>{d.categories.slice(0, 12).map((c) => (
              <Pressable key={c.id} role="link" aria-label={c.name} onPress={() => go(`/search?category=${c.slug}`)} style={{ width: '25%', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 2 }}><IconTile icon={c.icon} color={c.color} size={52} /><T v="tiny" center lines={2}>{c.name}</T></Pressable>
            ))}</Row>
          </Section>
          <Section title="Popular packages" action="See all" onAction={() => go('/packages')}><HScroll>{d.packages.map((p) => <ItemCard key={p.id} i={p} width={300} />)}</HScroll></Section>
          <Card onPress={() => go('/karma')} label={BRAND.wellnessScore}>
            <Row gap={16}><Ring value={score?.score ?? null} size={84} label={BRAND.wellnessScore} /><View style={{ flex: 1 }}><T v="h2">{BRAND.wellnessScore}</T><T v="small" c={C.sub}>{score?.score == null ? 'Log a few habits to see your lifestyle score.' : `A lifestyle score from what you log.${score.isDemo ? ' Includes demo data.' : ''}`}</T></View><Icon name="chevron-right" color={C.faint} /></Row>
          </Card>
          <Section title="Single tests" action="See all" onAction={() => go('/search?kind=TEST')}><HScroll>{d.tests.map((p) => <ItemCard key={p.id} i={p} width={290} />)}</HScroll></Section>
          <Section title="Scans at a centre" action="See all" onAction={() => go('/radiology')}>
            <Row wrap gap={10}>{d.scans.map((s) => <Card key={s.modality} onPress={() => go(`/radiology?modality=${s.modality}`)} label={MODALITIES[s.modality]} style={{ flexBasis: '46%', flexGrow: 1 }}><Icon name={SCAN_ICON[s.modality]} color="#33548C" size={28} /><T v="h3">{MODALITIES[s.modality]}</T><T v="small" c={C.sub}>From {formatMoney(s.from)}</T></Card>)}</Row>
          </Section>
          <Hero theme="indigo"><Row gap={14}><Icon name="robot-happy-outline" size={38} color={C.white} /><View style={{ flex: 1 }}><T v="h2" c={C.white}>Ask {BRAND.assistant}</T><T v="small" c={C.white}>How to prepare, what a test checks, or what is in your last report.</T></View></Row><Button small kind="outline" label="Start a chat" onPress={() => go('/wellio')} style={{ alignSelf: 'flex-start' }} /></Hero>
          <Section title="Talk to someone" action="See all" onAction={() => go('/consult')}><HScroll>{d.doctors.map((x) => <Card key={x.id} onPress={() => go(`/doctor/${x.id}`)} label={x.name} style={{ width: 200 }}><IconTile icon={x.kind === 'DIETITIAN' ? 'food-apple-outline' : 'doctor'} /><T v="h3" lines={1}>{x.name}</T><T v="small" c={C.sub}>{x.specialization}{'\n'}{plural(x.experienceYears, 'year')} · {formatMoney(x.fee)}</T></Card>)}</HScroll></Section>
          <Section title="Good to know" action="See all" onAction={() => go('/articles')}><HScroll>{d.articles.map((a) => <ArticleTile key={a.id} a={a} width={260} />)}</HScroll></Section>
        </>
      )}</Q>
    </Screen>
  )
}
