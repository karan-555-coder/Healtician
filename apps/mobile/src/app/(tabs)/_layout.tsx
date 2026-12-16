import { Tabs } from 'expo-router/js-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, F } from '@/lib/theme'
import { Icon } from '@/ui'

const TABS = [['index', 'Home', 'home'], ['support', 'Support', 'phone'], ['track', 'Track', 'map-marker'], ['consult', 'Consult', 'stethoscope'], ['profile', 'Profile', 'account']] as const
export default function TabLayout() {
  const { bottom } = useSafeAreaInsets()
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: C.brand, tabBarInactiveTintColor: C.faint, tabBarLabelStyle: { fontFamily: F.s, fontSize: 11 }, tabBarStyle: { backgroundColor: C.card, borderTopColor: C.line, height: 62 + bottom, paddingTop: 5 }, sceneStyle: { backgroundColor: C.bg } }}>
      {TABS.map(([name, title, icon]) => <Tabs.Screen key={name} name={name} options={{ title, tabBarIcon: ({ color, focused }) => <Icon name={focused || name === 'consult' ? icon : `${icon}-outline`} color={String(color)} size={24} /> }} />)}
    </Tabs>
  )
}
