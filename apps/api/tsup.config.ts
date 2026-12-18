import fs from 'node:fs'
import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { server: 'src/server.ts', setup: 'prisma/setup.ts', seed: 'prisma/seed.ts' },
  format: 'esm',
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Shared code is TypeScript source, so it is bundled; everything else stays in node_modules.
  noExternal: ['@glocal-health/shared'],
  // Prisma looks for its database engine next to the built code.
  onSuccess: async () => {
    const from = 'src/generated/prisma'
    for (const f of fs.readdirSync(from)) if (f.endsWith('.node')) fs.copyFileSync(`${from}/${f}`, `dist/${f}`)
  },
})
