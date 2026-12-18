import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { Platform, View } from 'react-native'
import { CONSENTS, type ConsentPurpose } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { ago, fmtDate } from '@/lib/format'
import { C } from '@/lib/theme'
import { Button, Card, Check, Link, Note, Pill, Q, Row, Screen, T, act, useGet } from '@/ui'
import { useMe } from '@/ui/cards'
import { confirm } from '@/ui/dialog'

const save = async () => {
  const text = JSON.stringify(await api.get('/me/export'), null, 2)
  if (Platform.OS === 'web') {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    a.href = url; a.download = 'my-data.json'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return
  }
  const file = new File(Paths.cache, 'my-data.json')
  file.create({ overwrite: true }); file.write(text)
  try { await Sharing.shareAsync(file.uri, { mimeType: 'application/json' }) } finally { file.delete() } // Health data should not stay in the cache.
}
export default function Privacy() {
  const q = useMe(), sessions = useGet<{ id: string; userAgent: string | null; lastUsedAt: string; current: boolean }[]>('/me/sessions')
  const remove = async () => { if (await confirm({ title: 'Delete your account?', body: 'Your account is deleted after 7 days. You can change your mind until then. Save a copy of your data first if you want one.', action: 'Schedule deletion', danger: true })) await act(() => api.post('/me/deletion'), 'Deletion is scheduled') }
  return (
    <Screen title="Privacy and data"><Q q={q}>{(me) => (
      <>
        <Card><T v="h2">What you agreed to</T>{(Object.keys(CONSENTS) as ConsentPurpose[]).map((k) => <Check key={k} label={CONSENTS[k].title} body={`${CONSENTS[k].body}${CONSENTS[k].required ? ' Required to use the app.' : ''}`} on={me.consents[k]} disabled={CONSENTS[k].required} onPress={() => act(() => api.post('/me/consents', { purpose: k, granted: !me.consents[k] }), 'Choice saved')} />)}</Card>
        <Card><T v="h2">Your data</T><T v="small" c={C.sub}>A file with everything in your account, including your family’s reports. Keep it somewhere safe.</T><Button kind="soft" icon="download" label="Save a copy" onPress={() => act(save)} /></Card>
        <Card><T v="h2">Signed-in devices</T><Q q={sessions} rows={1}>{(l) => l.map((s) => <Row key={s.id} between><View style={{ flex: 1 }}><T v="small" lines={1}>{s.userAgent ?? 'Unknown device'}</T><T v="tiny" c={C.sub}>Last used {ago(s.lastUsedAt).toLowerCase()}</T></View>{s.current ? <Pill tone="success" label="This device" /> : <Link label="Sign out" color={C.danger} onPress={() => act(() => api.del(`/me/sessions/${s.id}`), 'Signed out there')} />}</Row>)}</Q></Card>
        {me.deletion ? <><Note tone="danger" icon="delete-clock-outline">Your account will be deleted on {fmtDate(me.deletion.scheduledFor)}.</Note><Button label="Keep my account" onPress={() => act(() => api.del('/me/deletion'), 'Your account stays')} /></> : <Button kind="danger" label="Delete my account" onPress={remove} />}
      </>
    )}</Q></Screen>
  )
}
