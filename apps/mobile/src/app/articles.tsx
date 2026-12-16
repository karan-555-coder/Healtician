import { useEffect, useState } from 'react'
import { qs } from '@/lib/api'
import type { ArticleCard } from '@/lib/types'
import { Chips, Empty, Field, Q, Screen, useGet } from '@/ui'
import { ArticleTile } from '@/ui/cards'

export default function Articles() {
  const [tab, setTab] = useState(''), [text, setText] = useState(''), [term, setTerm] = useState('')
  useEffect(() => { const t = setTimeout(() => setTerm(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const saved = tab === '_saved', read = tab === '_read'
  const q = useGet<{ items: ArticleCard[]; categories: { slug: string; name: string }[] }>(`/catalog/articles${qs({ category: saved || read ? '' : tab, q: term, limit: 50 })}`)
  const mine = useGet<{ bookmarks: ArticleCard[]; history: ArticleCard[] }>('/reading')
  const list = (l: ArticleCard[]) => l.length ? l.map((a) => <ArticleTile key={a.id} a={a} />) : <Empty icon="book-open-outline" title="Nothing here yet" />
  return (
    <Screen title="Health articles"><Field label="Search articles" value={text} onChangeText={setText} />
      <Chips options={[['', 'All'], ...(q.data?.categories ?? []).map((c) => [c.slug, c.name] as const), ['_saved', 'Saved'], ['_read', 'Recently read']]} value={tab} onChange={setTab} />
      {saved || read ? <Q q={mine}>{(d) => list(saved ? d.bookmarks : d.history)}</Q> : <Q q={q}>{(d) => list(d.items)}</Q>}
    </Screen>
  )
}
