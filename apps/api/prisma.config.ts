import 'dotenv/config'
import { defineConfig } from 'prisma/config'

// MongoDB has no migrations: prisma/setup.ts creates the collections, indexes and rules.
export default defineConfig({ schema: 'prisma/schema.prisma' })
