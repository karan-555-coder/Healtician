import { View } from 'react-native'
import { BRAND } from '@glocal-health/shared'
import { api, saveSession } from '@/lib/api'
import { fmtDate } from '@/lib/format'
import { C } from '@/lib/theme'
import { Card, Divider, Hero, IconTile, ListRow, Note, Q, Row, Screen, T, act, go } from '@/ui'
import { useMe } from '@/ui/cards'
import { confirm } from '@/ui/dialog'

const GROUPS = [
  ['Health', [['file-document-outline', 'Reports', '/reports'], ['chart-line', 'Health tracker', '/tracker'], ['heart-circle-outline', BRAND.wellnessScore, '/karma'], ['food-apple-outline', 'Diet plans', '/diet-plans'], ['bell-ring-outline', 'Reminders', '/reminders']]],
  ['Bookings and payments', [['calendar-check-outline', 'Bookings', '/bookings'], ['file-upload-outline', 'Prescriptions', '/prescriptions'], ['credit-card-outline', 'Payments and refunds', '/payments'], ['star-circle-outline', 'Member plans', '/plans'], ['ticket-percent-outline', 'Offers', '/offers']]],
  ['Account', [['account-group-outline', 'Family', '/family'], ['map-marker-outline', 'Addresses', '/addresses'], ['gift-outline', 'Invite friends', '/refer'], ['account-cog-outline', 'Account details', '/account'], ['shield-lock-outline', 'Privacy and data', '/privacy'], ['book-open-outline', 'Health articles', '/articles']]],
] as const
export default function Profile() {
  const q = useMe()
  const leave = async () => {
    if (!(await confirm({ title: 'Sign out?', action: 'Sign out' }))) return
    await api.post('/auth/logout').catch(() => {}) // Offline sign-out still clears this device.
    await saveSession(null)
  }
  return (
    <Screen title="Profile" tab>
      <Q q={q} rows={1}>{(me) => (
        <>
          <Hero><Row gap={14}><IconTile icon="account" color={C.white} size={56} /><View style={{ flex: 1 }}><T v="h2" c={C.white}>{me.profile?.fullName}</T><T v="small" c={C.white}>{[me.phone && `+91 ${me.phone}`, me.email].filter(Boolean).join('\n')}</T></View></Row>{me.plan && <T v="small" c={C.white}>{me.plan.name} member, {me.plan.discountPercent}% off until {fmtDate(me.plan.endsAt)}</T>}</Hero>
          {me.deletion && <Note tone="danger" icon="delete-clock-outline">This account will be deleted on {fmtDate(me.deletion.scheduledFor)}. You can stop this under Privacy and data.</Note>}
        </>
      )}</Q>
      {GROUPS.map(([name, rows]) => <View key={name} style={{ gap: 8 }}><T v="h2">{name}</T><Card style={{ paddingVertical: 4, gap: 0 }}>{rows.map(([icon, title, to], i) => <View key={to}>{i > 0 && <Divider />}<ListRow icon={icon} title={title} onPress={() => go(to)} /></View>)}</Card></View>)}
      <Card style={{ paddingVertical: 4 }}><ListRow icon="logout" title="Sign out" danger onPress={leave} /></Card>
    </Screen>
  )
}
