import { View } from 'react-native'
import { BRAND } from '@glocal-health/shared'
import { fmtDay } from '@/lib/format'
import { C } from '@/lib/theme'
import type { Score } from '@/lib/types'
import { Button, Card, DemoNote, Hero, Note, Q, Row, Screen, Section, T, go, useGet } from '@/ui'
import { PeopleBar, usePeople } from '@/ui/cards'
import { LineChart, Ring } from '@/ui/charts'

export default function Karma() {
  const p = usePeople('canManageHealth'), q = useGet<Score>(p.who ? `/health/${p.who.id}/score` : null)
  return (
    <Screen title={BRAND.wellnessScore}><PeopleBar {...p} />
      <Q q={q}>{(s) => (
        <>
          <Hero style={{ alignItems: 'center', gap: 12 }}><Ring value={s.score} size={156} label={BRAND.wellnessScore} color={C.white} track="rgba(255,255,255,.25)" ink={C.white} /><T v="small" c={C.white} center>{s.score == null ? `We know ${s.coverage}% of what we need. The score appears at ${s.minCoverage}%.` : `Based on ${s.coverage}% of the inputs`}</T></Hero>
          {s.isDemo && <DemoNote text="Includes demo readings, not real measurements." />}
          <Note>{s.note}</Note>
          {s.history.length > 1 && <Section title="Your score over time"><Card><LineChart points={s.history.map((h) => ({ label: fmtDay(h.date), value: h.score }))} unit="of 100" /></Card></Section>}
          <Section title="What makes it up"><Card>{s.components.map((c) => (
            <View key={c.key} style={{ gap: 4, paddingVertical: 4 }}><Row between><T v="h3">{c.label}</T><T v="small" c={C.sub}>{c.score == null ? 'Not counted' : `${c.score} of 100`}</T></Row>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: '#E6EDEC' }}><View style={{ width: `${c.score ?? 0}%`, height: 6, borderRadius: 3, backgroundColor: C.brand }} /></View><T v="small" c={C.sub}>{c.detail} · worth {c.weight}%</T></View>
          ))}</Card></Section>
          {s.tips.length > 0 && <Section title="Where a small change helps most"><Card>{s.tips.map((t) => <View key={t.key}><T v="h3">{t.title}</T><T v="small" c={C.sub}>{t.body}</T></View>)}</Card></Section>}
          <Button label="Log today" icon="pencil-outline" onPress={() => go('/tracker')} />
        </>
      )}</Q>
    </Screen>
  )
}
