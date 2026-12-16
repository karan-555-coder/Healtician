import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { env, hmac, keys, sha256 } from './core'

/**
 * Documents are encrypted with AES-256-GCM before they leave the process, so
 * neither the disk nor the bucket ever holds a readable report.
 * Layout: 12-byte IV, 16-byte tag, ciphertext.
 */
const seal = (data: Buffer) => {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', keys.data, iv)
  const body = Buffer.concat([c.update(data), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body])
}
const open = (blob: Buffer) => {
  const d = crypto.createDecipheriv('aes-256-gcm', keys.data, blob.subarray(0, 12))
  d.setAuthTag(blob.subarray(12, 28))
  return Buffer.concat([d.update(blob.subarray(28)), d.final()])
}

interface Driver {
  put(key: string, data: Buffer): Promise<void>
  get(key: string): Promise<Buffer>
  del(key: string): Promise<void>
}

const root = path.resolve(env.STORAGE_DIR)
const disk: Driver = {
  async put(key, data) {
    const file = path.join(root, key)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, data, { mode: 0o600 })
  },
  get: (key) => fs.readFile(path.join(root, key)),
  del: (key) => fs.rm(path.join(root, key), { force: true }),
}

/** Minimal S3 client (SigV4), for S3, R2, MinIO or Supabase Storage. */
const s3Call = async (method: string, key: string, body?: Buffer) => {
  const url = new URL(`${env.S3_ENDPOINT}/${env.S3_BUCKET}/${key}`)
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = now.slice(0, 8)
  const hash = sha256(body ?? '')
  const headers = `host:${url.host}\nx-amz-content-sha256:${hash}\nx-amz-date:${now}\n`
  const signed = 'host;x-amz-content-sha256;x-amz-date'
  const scope = `${day}/${env.S3_REGION}/s3/aws4_request`
  const toSign = `AWS4-HMAC-SHA256\n${now}\n${scope}\n${sha256(`${method}\n${url.pathname}\n\n${headers}\n${signed}\n${hash}`)}`
  let k: Buffer | string = `AWS4${env.S3_SECRET_ACCESS_KEY}`
  for (const part of [day, env.S3_REGION, 's3', 'aws4_request']) k = crypto.createHmac('sha256', k).update(part).digest()
  const res = await fetch(url, {
    method,
    body: body ? new Uint8Array(body) : undefined,
    headers: {
      'x-amz-content-sha256': hash, 'x-amz-date': now,
      authorization: `AWS4-HMAC-SHA256 Credential=${env.S3_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signed}, Signature=${hmac(k, toSign)}`,
    },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) throw new Error(`object storage answered ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
const s3: Driver = {
  async put(key, data) { await s3Call('PUT', key, data) },
  get: (key) => s3Call('GET', key),
  async del(key) { await s3Call('DELETE', key) },
}

const driver = env.S3_BUCKET && env.S3_ENDPOINT ? s3 : disk

export const storage = {
  /** Keys are generated here, never taken from a file name. */
  async save(folder: 'reports' | 'prescriptions', data: Buffer) {
    const key = `${folder}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.bin`
    await driver.put(key, seal(data))
    return key
  },
  async read(key: string) {
    return open(await driver.get(key))
  },
  remove: (key: string) => driver.del(key),
}

/** Trusts the bytes, not the declared content type. */
export const sniffMime = (b: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | null =>
  b.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf'
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
  : null
