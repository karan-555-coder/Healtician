import { router } from 'expo-router'
import { Empty, Screen } from '@/ui'

export default function NotFound() {
  return <Screen title="Page not found"><Empty icon="compass-off-outline" title="There is nothing here" body="The link may be old." action="Go home" onAction={() => router.replace('/')} /></Screen>
}
