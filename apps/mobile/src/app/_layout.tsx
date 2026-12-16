import { PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold, useFonts } from '@expo-google-fonts/plus-jakarta-sans'
import { QueryClientProvider } from '@tanstack/react-query'
import { Stack, router } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef } from 'react'
import { Platform, View } from 'react-native'
import { loadSession, onSession } from '@/lib/api'
import { connect, disconnect } from '@/lib/live'
import { queryClient } from '@/lib/query'
import { useCart, useCompare, useSession, useWho } from '@/lib/store'
import { C, WIDTH } from '@/lib/theme'
import { DialogHost } from '@/ui/dialog'

void SplashScreen.preventAutoHideAsync()
onSession((session) => {
  useSession.setState({ session, ready: true })
  if (session && !session.needsProfile) connect()
  if (!session) {
    disconnect()
    queryClient.clear()
    useCart.getState().clear()
    useCompare.getState().clear()
    useWho.getState().set(null)
  }
})

type Kind = 'out' | 'new' | 'staff' | 'collector' | 'customer'
const HOME: Record<Kind, string> = { out: '/sign-in', new: '/register', staff: '/staff', collector: '/collector', customer: '/' }
const openedAt = Platform.OS === 'web' ? location.pathname : '/'
/** The address a page was opened with is kept only if this person may see it. */
const mayOpen = (k: Kind) => (k === 'customer' ? !/^\/(sign-in|recover|register|staff|collector)(\/|$)/.test(openedAt) : openedAt.startsWith(HOME[k]))

export default function Root() {
  const [loaded, failed] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold })
  const { ready, session } = useSession()
  useEffect(() => { void loadSession() }, [])
  const show = ready && (loaded || !!failed)
  useEffect(() => { if (show) void SplashScreen.hideAsync() }, [show])
  const kind: Kind = !session ? 'out' : session.role === 'COLLECTOR' ? 'collector' : session.role !== 'CUSTOMER' ? 'staff' : session.needsProfile ? 'new' : 'customer'
  const last = useRef<Kind | null>(null)
  // When a guard closes, the router picks any open screen. Send people to the right one on sign-in, sign-out and first load.
  useEffect(() => {
    if (!show || last.current === kind) return
    if (last.current || !mayOpen(kind)) router.replace(HOME[kind] as '/')
    last.current = kind
  }, [show, kind])
  if (!show) return null
  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="dark" />
      <View style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? '#DDE8E6' : C.bg }}>
        <View style={{ flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? WIDTH : undefined, alignSelf: 'center', overflow: 'hidden', backgroundColor: C.bg }}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
            <Stack.Protected guard={kind === 'out'}><Stack.Screen name="sign-in" /><Stack.Screen name="recover" /></Stack.Protected>
            <Stack.Protected guard={kind === 'new'}><Stack.Screen name="register" /></Stack.Protected>
            <Stack.Protected guard={kind === 'staff'}><Stack.Screen name="staff" /></Stack.Protected>
            <Stack.Protected guard={kind === 'collector'}><Stack.Screen name="collector/index" /><Stack.Screen name="collector/job/[id]" /></Stack.Protected>
            <Stack.Protected guard={kind === 'customer'}>
              <Stack.Screen name="(tabs)" />
              {['search', 'packages', 'radiology', 'compare', 'test/[slug]', 'package/[slug]', 'scan/[slug]', 'cart', 'checkout', 'offers', 'plans', 'payments', 'payment/[id]', 'bookings', 'booking/[id]', 'tracking/[id]',
                'reports', 'report/[id]', 'trends', 'tracker', 'karma', 'doctor/[id]', 'consultation/[id]', 'diet-plans', 'prescriptions', 'family', 'addresses', 'reminders', 'notifications', 'articles', 'article/[slug]',
                'wellio', 'support/[id]', 'refer', 'account', 'privacy'].map((n) => <Stack.Screen key={n} name={n} />)}
            </Stack.Protected>
          </Stack>
          <DialogHost />
        </View>
      </View>
    </QueryClientProvider>
  )
}
