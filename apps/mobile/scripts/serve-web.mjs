// Serves the exported app from dist, plus /check, a page that links every part of the demo. Only for this computer.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'

const DIST = join(import.meta.dirname, '..', 'dist'), PORT = Number(process.env.PORT ?? 8081)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2' }
if (!existsSync(join(DIST, 'index.html'))) { console.error('No build found. Run: npm run build:web'); process.exit(1) }

createServer((req, res) => {
  let path
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { return res.writeHead(400).end() }
  let file = path === '/check' ? join(import.meta.dirname, 'check.html') : normalize(join(DIST, path))
  if (path !== '/check' && file !== DIST && !file.startsWith(DIST + sep)) return res.writeHead(403).end()
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path)) return res.writeHead(404).end() // A missing asset is an error, a missing page is an app route.
    file = join(DIST, 'index.html')
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': path.startsWith('/_expo/') ? 'public, max-age=31536000, immutable' : 'no-cache' })
  createReadStream(file).pipe(res)
}).listen(PORT, 'localhost', () => console.log(`Everything: http://localhost:${PORT}/check\nApp only:   http://localhost:${PORT}`))
