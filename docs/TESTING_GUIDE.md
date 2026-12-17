# Testing guide

```bash
npm run typecheck     # every workspace
npm test              # API unit and workflow tests
npm run build         # API and admin production builds
```

The API tests start an empty MongoDB on this computer and build it with the real setup and seed on every run. The first run downloads MongoDB. They never use the database in `.env`. Service keys are blanked, so a test can never charge a card or send a message.

## What the automated tests cover

`apps/api/test/unit.test.ts` checks the shared rules: prices, coupons, lifecycle steps, dates, reference ranges, scoring, alerts.

`apps/api/test/database.test.ts` checks the database layer: empty fields, literal search, locks, parallel changes, unique fields and rules.

`apps/api/test/workflows.test.ts` uses the real API and database:

- **Sign-in and sessions:** wrong and reused codes, refresh token replay, suspension
- **Access:** every role against protected endpoints, one customer against another's data
- **Booking:** the whole journey from order to published report, repeated taps, full slots, cancel and reschedule, sample rejection
- **Changes before testing:** one person taken off, late cancellation, printed copy, payment by someone else, phone booking
- **Promises and notices:** late reports, visit and report messages, the free call
- **Payment:** sandbox success and failure, changed amounts, signature checks, repeated webhooks, refunds
- **Tracking:** location updates, privacy, simulated movement and its label
- **Reports:** release rules, encrypted files, share links that expire
- **Consultations, health tracking, AI safety rules, admin editing, data export and deletion**

There are no automated tests for the admin website or the mobile app yet. They are type-checked and were tested by hand.

## Checking by hand

Use two browser windows, or a phone and a computer. See the [README](../README.md#demo-accounts) for accounts.

1. In the app, book a test for home collection and pay with cash.
2. In the admin site as `ops@`, open the booking. It appears without reloading. Assign a collector.
3. Sign in to the app as that collector. Accept, start, arrive, then enter the barcodes, the cold box number, its temperature and the customer's visit code.
4. In the customer's app, watch the status and the map change.
5. As `lab@`, receive the samples with the box temperature, start testing, enter results and send them for checking.
6. As `pathologist@`, send the report back once, then sign and publish it.
7. In the customer's app, open the report, its PDF and the explanation. Share it and open the link in a private window. Book the free call.

Also try: a wrong visit code, a cancelled booking, a full slot, no internet, large text, and a screen reader.

## Before launch

- Run a load test on staging with your expected peak. No load test has been done.
- Test each outside service with its own test keys, including a failed payment and a refund.
- Test on real phones: at least one older Android, one recent iPhone. Check location, notifications and health data.
- Commission an outside security test.
