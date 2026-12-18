import * as Clipboard from 'expo-clipboard'
import { Platform, Share } from 'react-native'
import { BRAND, formatMoney } from '@glocal-health/shared'
import { fmtDate } from '@/lib/format'
import { C } from '@/lib/theme'
import { Button, Card, Empty, Hero, ListRow, Pill, Q, Screen, Section, T, act, useGet } from '@/ui'
import { toast } from '@/ui/dialog'

export default function Refer() {
  const q = useGet<{ code: string; reward: number; friends: { name: string; joinedAt: string; rewarded: boolean }[] }>('/subscriptions/referrals')
  return (
    <Screen title="Invite friends"><Q q={q}>{(d) => (
      <>
        <Hero theme="coral"><T v="h1" c={C.white}>You both get {formatMoney(d.reward)} off</T><T c={C.white}>Your friend gets a coupon when they join with your code. You get yours after their first report.</T><T v="h1" c={C.white} selectable style={{ letterSpacing: 4 }}>{d.code}</T></Hero>
        <Button icon="content-copy" label="Copy my code" onPress={async () => { await Clipboard.setStringAsync(d.code); toast('Code copied') }} />
        {Platform.OS !== 'web' && <Button kind="soft" icon="share-variant-outline" label="Share" onPress={() => act(() => Share.share({ message: `Join me on ${BRAND.name}. Use my code ${d.code} for ${formatMoney(d.reward)} off your first order.` }))} />}
        <Section title="Friends who joined">{d.friends.length ? <Card>{d.friends.map((f, i) => <ListRow key={i} icon="account" title={f.name} body={`Joined ${fmtDate(f.joinedAt)}`} right={<Pill tone={f.rewarded ? 'success' : 'neutral'} label={f.rewarded ? 'Reward sent' : 'No report yet'} />} />)}</Card> : <Empty icon="account-multiple-plus-outline" title="No one yet" />}</Section>
      </>
    )}</Q></Screen>
  )
}
