import fs from 'node:fs'
import path from 'node:path'
import express, { Router, type Response } from 'express'

/**
 * Serves the built admin website at /admin and the web app at /, when they were built next to the API.
 * One address then runs everything, so the browser needs no cross-site permissions.
 */
// The pages load maps from OpenStreetMap and unpkg, and the app's map runs inline in a frame.
const CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' https://unpkg.com", "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "img-src 'self' data: blob: https:", "font-src 'self' data:", "connect-src 'self' https: wss:", "frame-src 'self' https: blob:",
  "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'",
].join('; ')

const site = (dir: string) => {
  const r = Router()
  const page = (res: Response) => res.setHeader('cache-control', 'no-cache').sendFile(path.join(dir, 'index.html'))
  r.use((_req, res, next) => (res.setHeader('content-security-policy', CSP), next()))
  r.use(express.static(dir, {
    index: false,
    // File names change with every build, so they can be kept for a year. index.html must always be fresh.
    setHeaders: (res, file) => res.setHeader('cache-control', /[\\/](assets|_expo)[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache'),
  }))
  // A missing file is an error; any other address is a page of the app.
  r.get(/.*/, (req, res, next) => (req.method === 'GET' && !path.extname(req.path) ? page(res) : next()))
  return r
}

const built = (folder: string) => {
  const dir = path.resolve(process.cwd(), '..', folder, 'dist')
  return fs.existsSync(path.join(dir, 'index.html')) ? dir : null
}
export const webApps = () => {
  const r = Router(), admin = built('admin'), app = built('mobile')
  if (admin) r.use('/admin', site(admin))
  if (app) r.use(site(app))
  return { router: r, admin: !!admin, app: !!app }
}
