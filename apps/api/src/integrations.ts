import nodemailer from 'nodemailer'
import { AppError, demoMode, env, hmac, log, safeEqual } from './core'

/**
 * Every third-party service sits behind a function here. Each adapter reports
 * honestly when it is not configured; none of them fakes a success.
 */
export const integrationStatus = () => ({
  payments: env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'razorpay' : demoMode ? 'sandbox' : 'off',
  sms: env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID ? 'msg91' : demoMode ? 'on-screen code' : 'off',
  email: env.BREVO_API_KEY ? 'brevo' : env.SMTP_HOST ? 'smtp' : env.RESEND_API_KEY ? 'resend' : 'off',
  video: env.DAILY_API_KEY ? 'daily.co' : 'off',
  ai: env.ANTHROPIC_API_KEY ? env.AI_MODEL : 'rule-based',
  storage: env.S3_BUCKET ? 's3' : 'local disk',
  redis: env.REDIS_URL ? 'redis' : 'in-process',
  routing: env.OSRM_URL ? 'osrm' : 'straight-line estimate',
  demoMode,
})

const call = async (url: string, init: RequestInit & { timeoutMs?: number }) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 10_000) })
  const text = await res.text()
  if (!res.ok) {
    // The full answer can repeat a phone number or email, so only its error code reaches the message and the log.
    const code = /"(?:code|error|name|type)"\s*:\s*"([\w.-]{1,60})"/.exec(text)?.[1] ?? ''
    throw Object.defineProperty(new Error(`${new URL(url).host} answered ${res.status} ${code}`.trim()), 'body', { value: text, enumerable: false })
  }
  return text ? JSON.parse(text) : {}
}
const json = { 'content-type': 'application/json' }

// ───────────── Messaging ─────────────

/** Returns false when no provider is configured or the provider fails. */
export const sendSms = async (phone: string, otp: string): Promise<boolean> => {
  if (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID) return false
  try {
    const r = await call('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: { ...json, authkey: env.MSG91_AUTH_KEY },
      body: JSON.stringify({ template_id: env.MSG91_TEMPLATE_ID, mobile: `91${phone}`, otp }),
    })
    if (r.type !== 'success') throw new Error(`msg91 refused: ${String(r.message).replace(/\d{6,}/g, '…')}`)
    return true
  } catch (err) {
    log.error({ err }, 'sms failed')
    throw new AppError(503, 'OTP_UNAVAILABLE', 'We could not send a code right now. Please try again shortly.')
  }
}

export interface Attachment { filename: string; content: Buffer }

const sendSmtp = async (mail: { to: string; subject: string; text: string; attachments: Attachment[] }) => {
  const secure = env.SMTP_PORT === 465
  const local = ['localhost', '127.0.0.1'].includes(env.SMTP_HOST!)
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port: env.SMTP_PORT, secure,
    // Mail can carry codes and reports, so it never leaves this computer without encryption.
    requireTLS: !secure && !local,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    disableFileAccess: true, disableUrlAccess: true,
  })
  try {
    await transport.sendMail({ from: env.EMAIL_FROM, ...mail })
  } catch (err) {
    // The server's own words can repeat the address, so only the codes reach the log.
    const e = err as { code?: string; responseCode?: number }
    throw new Error(`smtp failed ${e.code ?? ''} ${e.responseCode ?? ''}`.trim())
  } finally {
    transport.close()
  }
}

/** "Glocal Health <care@example.com>" or a bare address, as Brevo wants it. */
const sender = (from: string) => {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from)
  return m ? { name: (m[1] ?? '').replace(/^"|"$/g, '') || undefined, email: m[2] } : { email: from.trim() }
}

/**
 * Uses Brevo when its key is set, then your SMTP server, then Resend. Returns false when none is.
 * Brevo and Resend send over HTTPS, so they work on hosts that block mail ports (such as Render's free plan).
 */
export const sendEmail = async (to: string, subject: string, text: string, attachments: Attachment[] = []): Promise<boolean> => {
  if (env.BREVO_API_KEY) {
    await call('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { ...json, accept: 'application/json', 'api-key': env.BREVO_API_KEY },
      body: JSON.stringify({
        sender: sender(env.EMAIL_FROM), to: [{ email: to }], subject, textContent: text,
        ...(attachments.length && { attachment: attachments.map((a) => ({ name: a.filename, content: a.content.toString('base64') })) }),
      }),
    })
    return true
  }
  if (env.SMTP_HOST) {
    await sendSmtp({ to, subject, text, attachments })
    return true
  }
  if (!env.RESEND_API_KEY) return false
  await call('https://api.resend.com/emails', {
    method: 'POST',
    headers: { ...json, authorization: `Bearer ${env.RESEND_API_KEY}` },
    body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text, attachments: attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64') })) }),
  })
  return true
}

/** Sends through Expo's push service. Returns the tokens that are no longer registered. */
export const sendPush = async (tokens: string[], msg: { title: string; body: string; link?: string | null }): Promise<string[]> => {
  if (!tokens.length) return []
  const r = await call('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { ...json, ...(env.EXPO_ACCESS_TOKEN && { authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` }) },
    body: JSON.stringify(tokens.map((to) => ({ to, title: msg.title, body: msg.body, data: { link: msg.link }, sound: 'default' }))),
  })
  return (r.data as any[]).flatMap((t, i) => (t.details?.error === 'DeviceNotRegistered' ? [tokens[i]!] : []))
}

// ───────────── Payments (Razorpay) ─────────────

export const razorpayOn = () => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET)
const rzpAuth = () => ({ authorization: `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}` })
const rzp = (path: string, body: unknown) =>
  call(`https://api.razorpay.com/v1${path}`, {
    method: 'POST',
    headers: { ...json, ...rzpAuth() },
    body: JSON.stringify(body),
  })
export const razorpay = {
  createOrder: (amount: number, receipt: string): Promise<{ id: string }> => rzp('/orders', { amount, currency: 'INR', receipt }),
  refund: (paymentId: string, amount: number, refundId: string): Promise<{ id: string; status: string }> =>
    rzp(`/payments/${paymentId}/refund`, { amount, receipt: refundId }),
  refunds: (paymentId: string): Promise<{ items: { id: string; receipt: string | null }[] }> => call(`https://api.razorpay.com/v1/payments/${paymentId}/refunds?count=100`, { headers: rzpAuth() }),
  verifyCheckout: (orderId: string, paymentId: string, signature: string) =>
    safeEqual(signature, hmac(env.RAZORPAY_KEY_SECRET!, `${orderId}|${paymentId}`)),
  verifyWebhook: (raw: Buffer, signature: string) =>
    !!env.RAZORPAY_WEBHOOK_SECRET && safeEqual(signature, hmac(env.RAZORPAY_WEBHOOK_SECRET, raw)),
}

// ───────────── Video (Daily.co) ─────────────

export const videoOn = () => !!env.DAILY_API_KEY
const daily = (path: string, body: unknown) =>
  call(`https://api.daily.co/v1${path}`, { method: 'POST', headers: { ...json, authorization: `Bearer ${env.DAILY_API_KEY}` }, body: JSON.stringify(body) })

/** Private room plus a per-person token, both valid only around the appointment. */
export const videoJoinUrl = async (room: string, opts: { name: string; isDoctor: boolean; from: Date; until: Date }) => {
  if (!videoOn()) throw new AppError(503, 'VIDEO_NOT_CONFIGURED', 'Video calls are not connected on this server yet. Your doctor will phone you instead.')
  const exp = Math.floor(opts.until.getTime() / 1000)
  const nbf = Math.floor(opts.from.getTime() / 1000)
  let url: string
  try {
    url = (await daily('/rooms', { name: room, privacy: 'private', properties: { exp, nbf, max_participants: 3, enable_chat: true } })).url
  } catch (err) {
    if (!String((err as { body?: string }).body).includes('already exists')) throw err
    url = (await call(`https://api.daily.co/v1/rooms/${room}`, { headers: { authorization: `Bearer ${env.DAILY_API_KEY}` } })).url
  }
  const { token } = await daily('/meeting-tokens', { properties: { room_name: room, user_name: opts.name, is_owner: opts.isDoctor, exp, nbf } })
  return `${url}?t=${token}`
}

// ───────────── Routing ─────────────

/** Road distance and time from OSRM, or null when it is off or unreachable. */
export const roadRoute = async (from: { lat: number; lng: number }, to: { lat: number; lng: number }) => {
  if (!env.OSRM_URL) return null
  try {
    const r = await call(`${env.OSRM_URL}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`, { timeoutMs: 2500 })
    const route = r.routes?.[0]
    return route ? { km: route.distance / 1000, minutes: route.duration / 60 } : null
  } catch (err) {
    log.warn({ err: String(err) }, 'routing failed, using estimate')
    return null
  }
}
