import fs from 'node:fs'
import path from 'node:path'

/**
 * Prisma's client does not expose which fields are optional, unique or indexed.
 * src/database.ts and prisma/setup.ts need that, so this reads it from the schema.
 */
interface Field { type: string; optional?: true; list?: true; hasDefault?: true; json?: true; model?: true; fk?: string[]; relation?: string }
interface Index { keys: Record<string, 1 | -1>; unique?: true }
interface Model { collection: string; fields: Record<string, Field>; indexes: Index[] }

const root = path.resolve(import.meta.dirname, '..')
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8')
const blocks = [...schema.matchAll(/^model (\w+) \{\r?\n([\s\S]*?)^\}/gm)].map((m) => [m[1]!, m[2]!] as const)
const names = new Set(blocks.map(([n]) => n))
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)

const models: Record<string, Model> = {}
for (const [name, body] of blocks) {
  const m: Model = { collection: /@@map\("(\w+)"\)/.exec(body)?.[1] ?? name, fields: {}, indexes: [] }
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim()
    const pair = /^@@(unique|index)\(\[(.+?)\]/.exec(line)
    if (pair) {
      const keys = Object.fromEntries(list(pair[2]!).map((k) => [k.replace(/\(.*/, ''), /Desc/.test(k) ? -1 : 1] as const))
      m.indexes.push({ keys, ...(pair[1] === 'unique' && { unique: true as const }) })
      continue
    }
    const f = /^(\w+)\s+(\w+)(\?|\[\])?(.*)$/.exec(line)
    if (!f || line.startsWith('@@')) continue
    const [, field, type, mark, rest] = f as unknown as [string, string, string, string | undefined, string]
    const rel = /@relation\((.*)\)/.exec(rest)?.[1]
    const fk = rel && /fields: \[(.+?)\]/.exec(rel)?.[1]
    m.fields[field] = {
      type,
      ...(mark === '?' && { optional: true }), ...(mark === '[]' && { list: true }), ...(/@default|@updatedAt/.test(rest) && { hasDefault: true }), ...(type === 'Json' && { json: true }),
      ...(names.has(type) && { model: true }), ...(fk && { fk: list(fk) }), ...(rel && /^"(\w+)"/.test(rel) && { relation: /^"(\w+)"/.exec(rel)![1]! }),
    }
    if (/@unique\b/.test(rest)) m.indexes.push({ keys: { [field]: 1 }, unique: true })
  }
  models[name] = m
}

const out = path.join(root, 'src/generated/model-meta.ts')
fs.writeFileSync(out, `// Written by scripts/model-meta.ts. Do not edit.
export interface FieldMeta { type: string; optional?: true; list?: true; hasDefault?: true; json?: true; model?: true; fk?: string[]; relation?: string }
export interface ModelMeta { collection: string; fields: Record<string, FieldMeta>; indexes: { keys: Record<string, 1 | -1>; unique?: true }[] }
export const MODELS: Record<string, ModelMeta> = ${JSON.stringify(models, null, 1)}
`)
console.log(`Read ${Object.keys(models).length} models.`)
