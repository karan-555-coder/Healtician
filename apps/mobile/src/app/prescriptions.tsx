import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { Platform, View } from 'react-native'
import { formatMoney } from '@glocal-health/shared'
import { api } from '@/lib/api'
import { fmtWhen, title } from '@/lib/format'
import { openUrl } from '@/lib/pay'
import { C } from '@/lib/theme'
import type { Prescription } from '@/lib/types'
import { Button, Card, Empty, Link, ListRow, Pill, Q, Row, Screen, T, act, go, useGet } from '@/ui'
import { confirm, toast } from '@/ui/dialog'

const upload = async (f: { uri: string; name: string; type?: string; file?: File }) => {
  const body = new FormData()
  // On web the browser gives a File. React Native takes an object with a uri.
  if (f.file) body.append('file', f.file, f.name)
  else body.append('file', { uri: f.uri, name: f.name, type: f.type ?? 'application/octet-stream' } as unknown as Blob)
  return api.post('/prescriptions', body)
}
export default function Prescriptions() {
  const q = useGet<Prescription[]>('/prescriptions')
  const file = async () => { const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'] }); const a = r.assets?.[0]; if (a) await act(() => upload({ uri: a.uri, name: a.name, type: a.mimeType, file: a.file }), 'Prescription uploaded') }
  const photo = async (camera: boolean) => {
    const ok = !camera || (await ImagePicker.requestCameraPermissionsAsync()).granted
    if (!ok) return toast('Allow camera access in your phone settings first', 'danger')
    const r = await (camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({ mediaTypes: ['images'], quality: 0.8 }), a = r.assets?.[0]
    if (a) await act(() => upload({ uri: a.uri, name: a.fileName ?? 'prescription.jpg', type: a.mimeType, file: a.file }), 'Prescription uploaded')
  }
  return (
    <Screen title="Prescriptions">
      <T c={C.sub}>Upload a prescription and our team will suggest matching tests. PDF, JPG or PNG up to 10 MB.</T>
      <Button icon="file-upload-outline" label="Choose a file" onPress={file} />{Platform.OS !== 'web' && <Row><Button style={{ flex: 1 }} kind="soft" icon="camera-outline" label="Camera" onPress={() => photo(true)} /><Button style={{ flex: 1 }} kind="soft" icon="image-outline" label="Photos" onPress={() => photo(false)} /></Row>}
      <Q q={q} empty={<Empty icon="file-document-outline" title="Nothing uploaded yet" />}>{(l) => l.map((p) => (
        <Card key={p.id}><Row between top><View style={{ flex: 1 }}><T v="h3" lines={1}>{p.fileName}</T><T v="small" c={C.sub}>{fmtWhen(p.createdAt)}</T></View><Pill label={p.status === 'UPLOADED' ? 'Waiting for review' : title(p.status)} tone={p.status === 'REVIEWED' ? 'success' : p.status === 'REJECTED' ? 'danger' : 'info'} /></Row>{p.reviewNote && <T v="small">{p.reviewNote}</T>}
          {p.suggestedTests.map((t) => <ListRow key={t.id} icon="test-tube" title={t.name} body={formatMoney(t.discountedPrice)} onPress={() => go(`/test/${t.slug}`)} />)}
          <Row gap={20}><Link label="Open" onPress={() => act(async () => openUrl((await api.get<{ url: string }>(`/prescriptions/${p.id}/link`)).url))} /><Link label="Delete" color={C.danger} onPress={async () => { if (await confirm({ title: 'Delete this prescription?', action: 'Delete', danger: true })) await act(() => api.del(`/prescriptions/${p.id}`), 'Deleted') }} /></Row></Card>
      ))}</Q>
    </Screen>
  )
}
