# API documentation

Base address: `PUBLIC_API_URL/api/v1`. Bodies and answers are JSON. The input rules for every call are in `packages/shared/src/schemas.ts`.

## Conventions

- **Signing in.** Ask for a code with `POST /auth/otp/request {phone}`, then `POST /auth/otp/verify {phone, code}`. Staff use `POST /auth/staff/login {email, password}`. Both return `accessToken` (15 minutes) and `refreshToken`. Send `Authorization: Bearer <accessToken>`. When it expires, call `POST /auth/refresh {refreshToken}` and keep the **new** refresh token.
- **Money** is in paise. **Times** are ISO 8601 in UTC. **Days** are `YYYY-MM-DD` in India time.
- **Lists** on admin calls take `page`, `limit` and often `q` and `status`, and return `{items, total}`.
- **Ordering twice.** `POST /bookings` needs an `idempotencyKey`. The same key returns the same booking.
- **Price check.** `POST /bookings` needs `expectedTotal`, the total the person saw. If it has changed, the API answers 409.

## Errors

```json
{ "error": { "code": "SLOT_UNAVAILABLE", "message": "Text you can show to the person", "details": [] } }
```

| Status | Meaning |
|---|---|
| 400 | The request cannot be done as asked |
| 401 | Sign in again |
| 403 | Not allowed, or consent is missing |
| 404 | Does not exist, or is not yours |
| 409 | Conflicts with the current state: slot full, price changed, step out of order |
| 410 | Link expired |
| 423 | Too many wrong visit codes (`CODE_LOCKED`) |
| 422 | A field is wrong. `details` lists `path` and `message` |
| 429 | Too many requests |
| 503 | An outside service is not connected or not answering |

## Changing a phone number or confirming an email

`POST /me/phone/request {phone}` sends a code to the new number and another to the current one. `POST /me/phone/confirm {phone, code, currentCode}` needs both. `POST /me/email/request` and `POST /me/email/confirm {code, currentCode}` work the same way for the email on the account. Only a confirmed email can recover an account.

## Live updates

Connect with socket.io to `PUBLIC_API_URL`, with `auth: { token: accessToken }`.

| Event | Sent to | Content |
|---|---|---|
| `tracking` | people watching the booking, and staff | `bookingId`, `location` (with `simulated`), `eta` |
| `booking:status` | same | `bookingId`, `status` |
| `booking:new`, `booking:unassigned` | staff who can see bookings | booking reference |
| `ticket` | the customer and staff | ticket `id` |
| `notification` | the person | the notification |

Send `booking:watch` with a booking ID to follow it, and `booking:unwatch` to stop. The answer says whether you may.

## Outside `/api/v1`

| Call | Use |
|---|---|
| `GET /health`, `GET /ready` | Is it running; are the database and Redis answering |
| `GET /pay/:token` | Payment page: Razorpay, or the labelled sandbox |
| `GET /files/:token` | Opens a report or prescription from a signed link |
| `GET /shared/:token` | A report someone shared |
| `GET /verify/:code` | Confirms that a report is genuine |
| `POST /webhooks/razorpay` | Razorpay events, with signature check |

## Endpoints

Generated from the route files. Everything except `/auth` and `/catalog` needs a signed-in person. `/collector` is for collectors and `/doctor` for doctors and dietitians.

### `/auth`

- `POST /auth/otp/request`
- `POST /auth/otp/verify`
- `POST /auth/staff/login`
- `POST /auth/refresh`
- `POST /auth/logout`
- `POST /auth/recover/start`
- `POST /auth/recover/verify`
- `POST /auth/recover/phone`
- `POST /auth/recover/complete`

### `/catalog`

- `GET /catalog/categories`
- `GET /catalog/search`
- `GET /catalog/tests/:slug`
- `GET /catalog/packages/:slug`
- `GET /catalog/compare`
- `GET /catalog/home`
- `GET /catalog/serviceability/:pincode`
- `GET /catalog/slots`
- `GET /catalog/centres`
- `GET /catalog/cities`
- `GET /catalog/plans`
- `GET /catalog/articles`
- `GET /catalog/articles/:slug`
- `GET /catalog/doctors`
- `GET /catalog/doctors/:id`

### `/me`

- `GET /me`
- `POST /me/register`
- `PATCH /me`
- `POST /me/location`
- `POST /me/phone/request`
- `POST /me/phone/confirm`
- `POST /me/email/request`
- `POST /me/email/confirm`
- `POST /me/consents`
- `GET /me/sessions`
- `DELETE /me/sessions/:id`
- `POST /me/push-token`
- `GET /me/export`
- `POST /me/deletion`
- `DELETE /me/deletion`

### `/family`

- `GET /family`
- `POST /family`
- `PATCH /family/:id`
- `DELETE /family/:id`
- `POST /family/:id/grants`
- `DELETE /family/grants/:id`
- `POST /family/grants/:id/accept`
- `GET /family/:id/bookings`

### `/addresses`

- `GET /addresses`
- `POST /addresses`
- `PUT /addresses/:id`
- `DELETE /addresses/:id`

### `/bookings`

- `POST /bookings/quote`
- `GET /bookings/coupons`
- `POST /bookings`
- `GET /bookings`
- `GET /bookings/:id`
- `GET /bookings/:id/tracking`
- `POST /bookings/:id/pay`
- `POST /bookings/:id/pay-link` gives a signed link so another person can pay
- `POST /bookings/:id/pay-cash`
- `POST /bookings/:id/cancel`
- `POST /bookings/:id/cancel-member` takes one person off and refunds what was paid for them
- `POST /bookings/:id/reschedule`
- `POST /bookings/:id/rate`

### `/prescriptions`

- `GET /prescriptions`
- `POST /prescriptions`
- `GET /prescriptions/:id/link`
- `DELETE /prescriptions/:id`

### `/reports`

- `GET /reports`
- `GET /reports/trends`
- `GET /reports/:id`
- `POST /reports/:id/explain`
- `GET /reports/:id/pdf-link`
- `POST /reports/:id/email` (sends the locked PDF to your own confirmed email)
- `GET /reports/:id/shares`
- `POST /reports/:id/shares`
- `DELETE /reports/:id/shares/:shareId`

### `/health/:memberId`

- `GET /health/:memberId/summary`
- `POST /health/:memberId/metrics`
- `DELETE /health/:memberId/metrics/:id`
- `PUT /health/:memberId/height`
- `PUT /health/:memberId/goals`
- `DELETE /health/:memberId/goals/:type`
- `GET /health/:memberId/activity`
- `PUT /health/:memberId/activity`
- `PUT /health/:memberId/lifestyle`
- `GET /health/:memberId/score`
- `GET /health/:memberId/diet-plans`

### `/consultations`

- `GET /consultations/slots`
- `GET /consultations`
- `POST /consultations` (send `freeForReportId` to use the free call that comes with a report)
- `GET /consultations/:id`
- `POST /consultations/:id/pay`
- `POST /consultations/:id/cancel`
- `POST /consultations/:id/join`

### `/notifications`

- `GET /notifications`
- `POST /notifications/read`

### `/reminders`

- `GET /reminders`
- `POST /reminders`
- `PUT /reminders/:id`
- `DELETE /reminders/:id`

### `/tickets`

- `GET /tickets`
- `POST /tickets`
- `GET /tickets/:id`
- `POST /tickets/:id/messages`

### `/reading`

- `GET /reading`
- `PUT /reading/:id/bookmark`
- `DELETE /reading/:id/bookmark`
- `PUT /reading/:id/read`

### `/subscriptions`

- `GET /subscriptions`
- `POST /subscriptions`
- `GET /subscriptions/referrals`

### `/payments`

- `GET /payments`
- `GET /payments/:id`

### `/wellio`

- `GET /wellio`
- `GET /wellio/:id`
- `DELETE /wellio/:id`
- `POST /wellio`

### `/collector`

- `GET /collector/me`
- `POST /collector/online`
- `GET /collector/jobs`
- `GET /collector/jobs/:id`
- `POST /collector/jobs/:id/accept`
- `POST /collector/jobs/:id/decline`
- `POST /collector/jobs/:id/start`
- `POST /collector/jobs/:id/arrive`
- `POST /collector/jobs/:id/collect`
- `POST /collector/jobs/:id/location`

### `/doctor`

- `GET /doctor/me`
- `GET /doctor/consultations`
- `GET /doctor/consultations/:id`
- `POST /doctor/consultations/:id/join`
- `POST /doctor/consultations/:id/complete`
- `POST /doctor/consultations/:id/no-show`
- `PUT /doctor/consultations/:id/diet-plan`

### `/admin`

| Call | Permission (any of) |
|---|---|
| `GET /admin/dashboard` | `dashboard.view` |
| `GET /admin/customers` | `customers.read` |
| `GET /admin/customers/:id` | `customers.read` |
| `POST /admin/customers/:id/status` | `customers.manage` |
| `POST /admin/customers/:id/quote` | `bookings.manage` |
| `POST /admin/customers/:id/bookings` (phone booking, cash only) | `bookings.manage` |
| `GET /admin/bookings` | `bookings.read` |
| `GET /admin/bookings/live` | `bookings.read` |
| `GET /admin/bookings/:id` | `bookings.read` |
| `GET /admin/bookings/:id/collectors` | `bookings.manage` |
| `POST /admin/bookings/:id/assign` | `bookings.manage` |
| `POST /admin/bookings/:id/visit-code` | `bookings.manage` |
| `POST /admin/bookings/:id/cancel` | `bookings.manage` |
| `POST /admin/bookings/:id/reschedule` | `bookings.manage` |
| `POST /admin/bookings/:id/receive` (needs the box temperature) | `samples.manage` |
| `POST /admin/bookings/:id/print-sent` | `bookings.manage` |
| `POST /admin/samples/:id/reject` | `samples.manage` |
| `POST /admin/bookings/:id/check-in` | `samples.manage`, `bookings.manage` |
| `POST /admin/bookings/:id/start-testing` | `samples.manage` |
| `GET /admin/reports` | `reports.read` |
| `GET /admin/reports/:id` | `reports.read` |
| `PUT /admin/reports/:id/results` | `reports.manage` |
| `POST /admin/reports/:id/submit` | `reports.manage` |
| `POST /admin/reports/:id/return` | `reports.verify` |
| `POST /admin/reports/:id/publish` | `reports.verify`, and not the person who entered the results |
| `GET /admin/reports/:id/pdf-link` | `reports.read` |
| `GET /admin/collectors` | `collectors.manage`, `bookings.read` |
| `PATCH /admin/collectors/:id` | `collectors.manage` |
| `GET /admin/slots` | `labs.manage`, `bookings.read` |
| `PATCH /admin/slots/:id` | `labs.manage` |
| `GET /admin/centres/:id/services` | `labs.manage` |
| `PUT /admin/centres/:id/services` | `labs.manage` |
| `GET /admin/consultations` | `consultations.read` |
| `POST /admin/consultations/:id/cancel` | `consultations.manage` |
| `GET /admin/payments` | `payments.read` |
| `POST /admin/payments/:id/refund` | `payments.refund` |
| `POST /admin/refunds/:id/retry` | `payments.refund` |
| `GET /admin/tickets` | `support.manage` |
| `GET /admin/tickets/:id` | `support.manage` |
| `POST /admin/tickets/:id/messages` | `support.manage` |
| `POST /admin/tickets/:id/status` | `support.manage` |
| `GET /admin/prescriptions` | `support.manage` |
| `GET /admin/prescriptions/:id/link` | `support.manage` |
| `POST /admin/prescriptions/:id/review` | `support.manage` |
| `POST /admin/notifications/broadcast` | `notifications.send` |
| `GET /admin/notifications/broadcasts` | `notifications.send` |
| `GET /admin/audit` | `audit.read` |
| `GET /admin/roles` | `roles.manage` |
| `PUT /admin/roles/:id` | `roles.manage` |
| `GET /admin/staff` | `roles.manage` |
| `POST /admin/staff` | `roles.manage` |
| `PATCH /admin/staff/:id` | `roles.manage` |

### `/admin/catalog/:resource`

`GET` (list), `GET /:id`, `POST`, `PATCH /:id` and `DELETE /:id` for each of these. A record in use cannot be deleted (409 `IN_USE`); hide it instead.

| Resource | Permission to change |
|---|---|
| `categories`, `tests`, `packages`, `parameters` | `catalog.manage` |
| `laboratories` | `labs.manage` |
| `coupons`, `offers`, `plans` | `marketing.manage` |
| `articles`, `articleCategories` | `content.manage` |
| `doctors` | `doctors.manage` |
