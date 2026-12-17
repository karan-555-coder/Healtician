import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// ADMIN_BASE=/admin/ when the API serves this site under /admin.
export default defineConfig({ base: process.env.ADMIN_BASE ?? '/', plugins: [react()], build: { target: 'es2022' } })
