import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { server: 'src/server.ts', seed: 'prisma/seed.ts' },
  format: 'esm',
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Shared code is TypeScript source, so it is bundled; everything else stays in node_modules.
  noExternal: ['@healthician/shared'],
})
