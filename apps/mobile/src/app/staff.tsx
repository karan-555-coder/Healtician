import { ROLE_LABELS } from '@glocal-health/shared'
import { api, saveSession } from '@/lib/api'
import { useSession } from '@/lib/store'
import { Empty, Screen, act } from '@/ui'

export default function Staff() {
  const role = useSession((s) => s.session?.role)
  return <Screen><Empty icon="monitor-dashboard" title="Use the staff website" body={`This account is for ${role ? ROLE_LABELS[role].toLowerCase() : 'staff'} work, which happens on the website. This app is for customers and sample collectors.`} action="Sign out" onAction={async () => { await act(() => api.post('/auth/logout')); await saveSession(null) }} /></Screen>
}
