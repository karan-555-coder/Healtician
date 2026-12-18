import { Router, raw, urlencoded, type Response } from 'express'
import { BRAND, formatMoney } from '@glocal-health/shared'
import { limiter } from '../auth'
import { AppError, db, demoMode, env, h, must, randomToken, readLink, sha256 } from '../core'
import { createMissing } from '../database'
import { razorpay } from '../integrations'
import { markFailed, markPaid } from '../services/payments'
import { contentHash, reportPdf } from '../services/reports'
import { storage } from '../storage'

/** Pages opened in a browser: checkout, documents, shared and verified reports. */
export const webRoutes = Router()

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const html = (res: Response, title: string, body: string, opts: { script?: string; allowRazorpay?: boolean; status?: number } = {}) => {
  const nonce = randomToken(12)
  res.setHeader('content-security-policy', [
    "default-src 'none'", `style-src ${opts.allowRazorpay ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    `script-src 'nonce-${nonce}'${opts.allowRazorpay ? ' https://checkout.razorpay.com' : ''}`, "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
    ...(opts.allowRazorpay ? ['frame-src https://api.razorpay.com https://checkout.razorpay.com', 'connect-src https://*.razorpay.com', 'img-src https: data:'] : []),
  ].join('; '))
  res.setHeader('cache-control', 'no-store')
  res.setHeader('referrer-policy', 'no-referrer')
  res.status(opts.status ?? 200).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style nonce="${nonce}">body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#10302e;background:#f3f8f7;display:grid;min-height:100vh;place-items:center}main{width:min(420px,calc(100vw - 32px));box-sizing:border-box;background:#fff;border:1px solid #d9e6e4;border-radius:20px;padding:28px}h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:#4c6664}.amt{font-size:34px;font-weight:700;color:#10302e}.note{background:#fff1d6;color:#6b4200;border-radius:12px;padding:12px 14px}button{width:100%;min-height:50px;border-radius:14px;border:0;font:600 16px system-ui;background:#0b7a75;color:#fff;margin-top:10px;cursor:pointer}button.alt{background:#e9f2f1;color:#10302e}dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:0}dt{color:#4c6664}dd{margin:0;font-weight:600;text-align:right;overflow-wrap:anywhere}.ok{color:#17703b}.bad{color:#b3261e}</style>
<main>${body}</main>${opts.allowRazorpay ? `<script nonce="${nonce}" src="https://checkout.razorpay.com/v1/checkout.js"></script>` : ''}${opts.script ? `<script nonce="${nonce}">${opts.script}</script>` : ''}</html>`)
}
/** Friendly page instead of JSON when a link is bad or stale. */
const page = (fn: (req: Parameters<Parameters<typeof h>[0]>[0], res: Response) => Promise<unknown>) => h(async (req, res) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (!(err instanceof AppError)) throw err
    html(res, BRAND.name, `<h1>We can't open this</h1><p>${esc(err.message)}</p>`, { status: err.status })
  }
})

// ───────────── Checkout ─────────────

const form = urlencoded({ extended: false, limit: '10kb' })
const returnLink = (paymentId: string) => `${BRAND.scheme}://payment/${paymentId}`
const done = (res: Response, paymentId: string, ok: boolean) =>
  html(res, ok ? 'Payment received' : 'Payment not completed', `<h1 class="${ok ? 'ok' : 'bad'}">${ok ? 'Payment received' : 'Payment not completed'}</h1><p>${ok ? 'You can close this page and go back to the app.' : 'No money was taken. Go back to the app to try again.'}</p>`, {
    script: `try{window.opener&&window.opener.postMessage({type:'payment',id:${JSON.stringify(paymentId)}},'*')}catch(e){}setTimeout(function(){if(window.opener)window.close();else if(/Android|iPhone|iPad/.test(navigator.userAgent))location.href=${JSON.stringify(returnLink(paymentId))}},900)`,
  })

const payment = async (token: string) => {
  const link = readLink<{ paymentId: string; payer?: string }>(token, 'pay')
  const p = must(await db.payment.findUnique({ where: { id: link.paymentId }, include: { user: { include: { profile: true } } } }), 'Payment')
  return { ...p, shared: link.payer === 'other' }
}

webRoutes.get('/pay/:token', page(async (req, res) => {
  const token = String(req.params.token)
  const p = await payment(token)
  if (p.status === 'PAID') return done(res, p.id, true)
  if (p.provider === 'SANDBOX')
    return html(res, 'Test payment', `<h1>Test payment</h1><p class="note">This is a sandbox. No payment gateway is connected and no money moves.</p><p class="amt">${formatMoney(p.amount)}</p><form method="post" action="/pay/${esc(token)}/sandbox"><button name="outcome" value="success">Mark test payment as successful</button><button class="alt" name="outcome" value="fail">Make it fail</button></form>`)
  const options = JSON.stringify({ key: env.RAZORPAY_KEY_ID, order_id: p.providerOrderId, amount: p.amount, currency: 'INR', name: BRAND.name, prefill: p.shared ? {} : { name: p.user.profile?.fullName, contact: p.user.phone ? `+91${p.user.phone}` : undefined, email: p.user.email }, theme: { color: '#0B7A75' } }).replace(/</g, '\\u003c')
  html(res, 'Secure checkout', `<h1>Secure checkout</h1><p class="amt">${formatMoney(p.amount)}</p><button id="pay">Pay now</button><form id="f" method="post" action="/pay/${esc(token)}/razorpay"><input type="hidden" name="razorpay_payment_id"><input type="hidden" name="razorpay_order_id"><input type="hidden" name="razorpay_signature"></form>`, {
    allowRazorpay: true,
    script: `var o=${options};o.handler=function(r){var f=document.getElementById('f');['razorpay_payment_id','razorpay_order_id','razorpay_signature'].forEach(function(k){f.elements[k].value=r[k]});f.submit()};function go(){new Razorpay(o).open()}document.getElementById('pay').onclick=go;go()`,
  })
}))
webRoutes.post('/pay/:token/sandbox', form, page(async (req, res) => {
  const p = await payment(String(req.params.token))
  if (p.provider !== 'SANDBOX' || !demoMode) throw new AppError(403, 'FORBIDDEN', 'Test payments are off')
  const ok = req.body.outcome === 'success'
  if (ok) await markPaid(p.id, `sandbox_pay_${randomToken(10)}`)
  else await markFailed(p.id, 'Declined in the sandbox')
  done(res, p.id, ok)
}))
webRoutes.post('/pay/:token/razorpay', form, page(async (req, res) => {
  const p = await payment(String(req.params.token))
  const { razorpay_payment_id: pid, razorpay_signature: sig } = req.body as Record<string, string>
  if (!pid || !sig || !p.providerOrderId || p.provider !== 'RAZORPAY' || !razorpay.verifyCheckout(p.providerOrderId, pid, sig)) throw new AppError(400, 'BAD_SIGNATURE', 'We could not verify this payment. If money left your account, it will be matched automatically within a few minutes.')
  await markPaid(p.id, pid)
  done(res, p.id, true)
}))

/** Needs the raw body, so it is mounted before the JSON parser. */
export const webhookRoutes = Router()
webhookRoutes.post('/razorpay', raw({ type: '*/*', limit: '200kb' }), h(async (req) => {
  if (!razorpay.verifyWebhook(req.body, req.get('x-razorpay-signature') ?? '')) throw new AppError(401, 'BAD_SIGNATURE', 'Signature mismatch')
  const event = JSON.parse(req.body.toString())
  const entity = event.payload?.payment?.entity
  const p = entity?.order_id ? await db.payment.findUnique({ where: { providerOrderId: entity.order_id } }) : null
  if (p && event.event === 'payment.captured') {
    if (entity.amount !== p.amount || entity.currency !== 'INR') throw new AppError(400, 'AMOUNT_MISMATCH', 'Amount mismatch')
    await markPaid(p.id, entity.id)
  } else if (p && event.event === 'payment.failed') await markFailed(p.id, entity.error_description ?? 'Declined')
  // Recorded last: a failure above makes Razorpay retry, and the handlers are idempotent.
  const eventId = req.get('x-razorpay-event-id') ?? sha256(req.body)
  await createMissing(db, 'webhookEvent', [{ id: eventId, provider: 'RAZORPAY' }], { id: eventId }, (e) => e.id)
  return { ok: true }
}))

// ───────────── Documents ─────────────

const open = limiter('weblink', 60_000, 60)
const sendFile = (res: Response, file: Buffer, name: string, mime: string) => {
  res.setHeader('cache-control', 'private, no-store')
  res.setHeader('content-disposition', `inline; filename="${name.replace(/[^\w.\- ]/g, '_')}"`)
  res.setHeader('x-robots-tag', 'noindex')
  res.type(mime).send(file)
}
webRoutes.get('/files/:token', open, page(async (req, res) => {
  const { id, kind } = readLink<{ id: string; kind: string }>(String(req.params.token), 'report', 'prescription')
  if (kind === 'report') {
    const { file, name } = await reportPdf(id)
    return sendFile(res, file, name, 'application/pdf')
  }
  const p = must(await db.prescription.findUnique({ where: { id } }), 'File')
  sendFile(res, await storage.read(p.fileKey), p.fileName, p.mimeType)
}))

webRoutes.get('/shared/:token', open, page(async (req, res) => {
  const where = { tokenHash: sha256(String(req.params.token)), revokedAt: null, expiresAt: { gt: new Date() } }
  // Claim a view first, so the limit holds under parallel requests.
  const { count } = await db.reportShare.updateMany({ where: { ...where, views: { lt: db.reportShare.fields.maxViews } }, data: { views: { increment: 1 } } })
  if (!count) throw new AppError(410, 'LINK_EXPIRED', 'This link has expired or was turned off. Ask for a new one.')
  const s = await db.reportShare.findUniqueOrThrow({ where: { tokenHash: where.tokenHash } })
  await db.auditLog.create({ data: { action: 'report.opened_by_link', entity: 'lab_report', entityId: s.reportId, ip: req.ip } })
  const { file, name } = await reportPdf(s.reportId)
  sendFile(res, file, name, 'application/pdf')
}))

/** Confirms that a printed report is genuine without revealing any result. */
webRoutes.get('/verify/:code', open, page(async (req, res) => {
  const r = await db.labReport.findFirst({ where: { verificationCode: String(req.params.code).toUpperCase(), status: 'PUBLISHED' }, include: { member: true, laboratory: true, parameters: true } })
  if (!r) return html(res, 'Not found', `<h1 class="bad">No matching report</h1><p>${BRAND.name} did not issue a report with this code. Check the code on the report and try again.</p>`, { status: 404 })
  const intact = r.contentHash === contentHash(r)
  const initials = r.member.fullName.split(/\s+/).map((w) => `${w[0]}${'•'.repeat(Math.max(1, w.length - 1))}`).join(' ')
  html(res, 'Report verification', `<h1 class="${intact ? 'ok' : 'bad'}">${intact ? 'Genuine report' : 'This record has changed'}</h1><p>${intact ? `Issued by ${BRAND.name}. Compare these details with the report you have.` : 'The stored results no longer match what was published. Contact the laboratory.'}</p>${r.isDemo ? '<p class="note">Demo data. Not a real clinical result.</p>' : ''}<dl><dt>Report</dt><dd>${esc(r.code)}</dd><dt>Patient</dt><dd>${esc(initials)}</dd><dt>Laboratory</dt><dd>${esc(r.laboratory.name)}</dd><dt>Published</dt><dd>${esc(r.publishedAt!.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }))}</dd><dt>Values</dt><dd>${r.parameters.length}</dd></dl>`)
}))
