import { useLocalSearchParams } from 'expo-router'
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { fmtDate } from '@/lib/format'
import { C } from '@/lib/theme'
import type { ArticleCard } from '@/lib/types'
import { Disclaimer, Hero, Icon, IconButton, Q, Screen, Section, T, act, useGet } from '@/ui'
import { ArticleTile } from '@/ui/cards'

/** Articles are plain text with light markdown: headings, bullets and bold. */
const Body = ({ text }: { text: string }) => text.split(/\n{2,}/).map((b, i) => {
  const plain = b.replace(/\*\*/g, '')
  return /^#+\s/.test(b) ? <T key={i} v="h2" style={{ marginTop: 6 }}>{plain.replace(/^#+\s/, '')}</T> : <T key={i} selectable style={{ fontSize: 16, lineHeight: 26 }}>{plain.replace(/^[-*]\s/gm, '• ')}</T>
})
export default function Article() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const q = useGet<ArticleCard & { body: string; updatedAt: string; related: ArticleCard[] }>(`/catalog/articles/${slug}`), id = q.data?.id
  const saved = !!useGet<{ bookmarks: ArticleCard[] }>('/reading').data?.bookmarks.some((b) => b.id === id)
  useEffect(() => { if (id) void api.put(`/reading/${id}/read`).catch(() => {}) }, [id]) // History only, never worth an error.
  return (
    <Screen title="Article" right={id && <IconButton icon={saved ? 'bookmark' : 'bookmark-outline'} label={saved ? 'Remove from saved' : 'Save article'} color={C.brand} onPress={() => void act(() => (saved ? api.del(`/reading/${id}/bookmark`) : api.put(`/reading/${id}/bookmark`)), saved ? 'Removed' : 'Saved')} />}>
      <Q q={q}>{(a) => <><Hero theme={a.theme}><Icon name={a.icon} size={36} color={C.white} /><T v="h1" c={C.white}>{a.title}</T><T v="small" c={C.white}>{a.author} · {fmtDate(a.publishedAt)} · {a.readMinutes} min</T></Hero><Body text={a.body} /><Disclaimer />{a.related.length > 0 && <Section title="Read next">{a.related.map((r) => <ArticleTile key={r.id} a={r} />)}</Section>}</>}</Q>
    </Screen>
  )
}
