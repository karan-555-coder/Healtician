import { useInfiniteQuery } from '@tanstack/react-query'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { MODALITIES, type ModalityKey } from '@glocal-health/shared'
import { api, qs } from '@/lib/api'
import { plural } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Category, Item } from '@/lib/types'
import { Button, Chip, Chips, Empty, Failed, Field, HScroll, Icon, Screen, Skeleton, T, go, useGet } from '@/ui'
import { ItemCard, useCartBar } from '@/ui/cards'

interface Page { items: Item[]; total: number; page: number; hasMore: boolean }
export interface Filters { q?: string; kind?: string; category?: string; modality?: string; sort?: string; maxPrice?: number; noFasting?: boolean }
export const useSearch = (f: Filters) => useInfiniteQuery({ queryKey: ['search', f], queryFn: ({ pageParam }) => api.get<Page>(`/catalog/search${qs({ ...f, page: pageParam, limit: 20 })}`), initialPageParam: 1, getNextPageParam: (p) => (p.hasMore ? p.page + 1 : undefined) })
export const Results = ({ q, compare }: { q: ReturnType<typeof useSearch>; compare?: { ids: string[]; toggle: (id: string) => void } }) => {
  if (q.isError && !q.data) return <Failed error={q.error} retry={q.refetch} />
  if (!q.data) return <Skeleton />
  const items = q.data.pages.flatMap((p) => p.items), total = q.data.pages[0]!.total
  if (!items.length) return <Empty title="No matches" body="Try a shorter name or remove a filter. You can also upload a prescription and we will suggest tests." action="Upload a prescription" onAction={() => go('/prescriptions')} />
  return (
    <>
      <T v="small" c={C.sub}>{plural(total, 'result')}</T>
      {items.map((i) => <ItemCard key={i.id} i={i} compare={compare && i.kind === 'PACKAGE' ? { on: compare.ids.includes(i.id), toggle: () => compare.toggle(i.id) } : undefined} />)}
      {q.hasNextPage && <Button kind="outline" label="Show more" onPress={() => q.fetchNextPage()} />}
    </>
  )
}
const SORT = [['popular', 'Popular'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['name', 'Name']] as const
export default function Search() {
  const p = useLocalSearchParams<{ category?: string; kind?: string; q?: string }>()
  const [text, setText] = useState(p.q ?? ''), [term, setTerm] = useState(p.q ?? '')
  const [f, setF] = useState<Filters>({ kind: p.kind, category: p.category, sort: 'popular' })
  useEffect(() => { const t = setTimeout(() => setTerm(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const cats = useGet<Category[]>('/catalog/categories').data ?? []
  const imaging = cats.find((c) => c.slug === f.category)?.kind === 'RADIOLOGY'
  const q = useSearch({ ...f, q: term, modality: imaging && !term ? (f.modality ?? 'XRAY') : undefined })
  const put = (x: Partial<Filters>) => setF((o) => ({ ...o, ...x }))
  return (
    <Screen title={cats.find((c) => c.slug === f.category)?.name ?? 'Search'} footer={useCartBar()}>
      <Field label="Search" value={text} onChangeText={setText} autoFocus={!p.category && !p.kind} placeholder="Try thyroid, CBC or MRI" returnKeyType="search" right={<Icon name="magnify" color={C.sub} />} />
      <Chips options={[['', 'Everything'], ...cats.map((c) => [c.slug, c.name] as const)]} value={f.category ?? ''} onChange={(c) => put({ category: c || undefined })} />
      {imaging && !term && <Chips options={Object.entries(MODALITIES) as [ModalityKey, string][]} value={(f.modality ?? 'XRAY') as ModalityKey} onChange={(m) => put({ modality: m })} />}
      <HScroll gap={8}>
        {([['TEST', 'Tests only'], ['PACKAGE', 'Packages only']] as const).map(([k, l]) => <Chip key={k} label={l} on={f.kind === k} onPress={() => put({ kind: f.kind === k ? undefined : k })} />)}
        <Chip label="No fasting" on={f.noFasting} onPress={() => put({ noFasting: !f.noFasting })} />
        <Chip label="Under ₹500" on={f.maxPrice === 50000} onPress={() => put({ maxPrice: f.maxPrice === 50000 ? undefined : 50000 })} />
        <Chip label="Under ₹1,500" on={f.maxPrice === 150000} onPress={() => put({ maxPrice: f.maxPrice === 150000 ? undefined : 150000 })} />
      </HScroll>
      <Chips options={SORT} value={f.sort as 'popular'} onChange={(s) => put({ sort: s })} />
      <Results q={q} />
    </Screen>
  )
}
