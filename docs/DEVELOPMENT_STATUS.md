# Development status

As of 17 December 2026. Anything not listed as tested was not tested.

## Modules

| # | Module | State | Limits |
|---|---|---|---|
| 1 | Sign-in and onboarding | Done | Codes by email (SMTP or Resend); codes by text message need MSG91 |
| 2 | Home | Done | |
| 3 | Test booking, search, compare | Done | Demo catalogue and prices |
| 4 | Radiology | Done | |
| 5 | Cart and checkout | Done | Real payments need Razorpay |
| 6 | Home collection and collector screens | Done | Barcodes are typed, not scanned |
| 7 | Live tracking | Done | The collector's app must stay open to share location. Demo movement is simulated and labelled |
| 8 | Reports | Done | |
| 9 | Report explanation | Done | Rule-based until an AI key is set |
| 10 | Wellio assistant | Done | Same |
| 11 | Health tracker | Done | |
| 12 | Health Karma | Done | A wellness score of our own, not a clinical measure |
| 13 | Steps and calories | Partly | Manual entry works. **Apple Health and Health Connect are not linked**; the app says so |
| 14 | Doctors and dietitians | Done | Video needs Daily.co |
| 15 | Family health | Done | |
| 16 | Notifications and reminders | Done | In-app works. Phone push needs an Expo project ID |
| 17 | Offers, plans, referrals | Done | |
| 18 | Articles and editing | Done | Have a clinician review the sample articles |
| – | Admin website | Done | |
| – | API, database, jobs | Done | |
| – | Docker, CI, backups | Written | Never run, see below |

## The booking pipeline

The steps follow what Healthians describes in public: its app listing, interviews and reviews. Its internal laboratory process is not public, so this is not proof of an exact match. Name, logo, text and code are our own.

1. Order in the app, or by phone through operations. The customer sees when to expect the report.
2. The collector for that pincode is assigned. If they are full or decline, one from the same district is. If nobody is free, operations sees it on the dashboard. The customer gets a notice with the collector's name on the day.
3. The collector takes the samples and types the barcodes, cold box number and temperature. There is no scanning yet.
4. The laboratory records the box temperature on arrival. Outside the safe range it must write down its decision.
5. The laboratory enters results. A pathologist, always a different person, signs them or sends them back.
6. The customer gets the report in the app and, if their email is confirmed, as a locked PDF by email. They also get one free call within 14 days, a printed copy if ordered, and a reminder after 180 days.

**Area covered.** All 463 pincodes in Delhi, Noida and Greater Noida, Ghaziabad and Haryana, from the India Post directory in `apps/api/prisma/north-pincodes.ts`. The demo adds one invented phlebotomist for each, marked "(demo)", with the placeholder phone `9000` plus the pincode. All samples go to the Gurugram laboratory. Check with a pathologist that samples from far districts such as Sirsa can reach it in time.

A booking can be cancelled until testing starts, as a whole or for one person.

**Our own assumptions, to confirm or change** (all in `packages/shared/src/domain.ts` except the reminder, which is in `apps/api/src/services/reports.ts`): ₹100 for a printed copy, 14 days for the free call, 180 days for the reminder, 2 to 8 °C for the box, full refund until testing starts. The laboratory director must confirm the temperature range for each sample type.

**Not built:** live temperature from the box (needs hardware), a partner or affiliate app.

## What was tested

| Area | How | Result |
|---|---|---|
| API | 87 automated tests on a real MongoDB | Pass |
| API on MongoDB Atlas | The built API on 18 December: cash booking to published report and PDF, sandbox payment, refund, repeated taps, five people after one place | Pass |
| Type checks and production builds | All workspaces | Pass |
| Clean install and production start of the API | By hand, with the Dockerfile's steps | Pass |
| Admin website | By hand in Chrome: every page, at 1440 and 390 px; one booking from order to published report; refunds, support, prescriptions, staff, roles, catalogue | Pass |
| Mobile app | In Chrome at 390 and 430 px against the real API: 40 screens opened; registration, account recovery, number change, email confirmation, family sharing between two accounts, coupon, cash checkout, reschedule, rating, deletion requested and cancelled, diet plan; booking with sandbox payment, scan with prescription, failed payment and retry, tracking, report with PDF and share link, appointment, plan, support, family member, address, tracker, reminder, data export, Wellio, the collector's whole job | Pass |
| New pipeline | By hand in Chrome on 17 December: two-person booking, one person taken off, collection with the box, a warm box, results, sent back, signed as urgent, free call, printed copy, reorder, payment by someone else, phone booking, call request | Pass |
| Security | One review of the API code by a separate AI reviewer | 12 findings. The exploitable ones are fixed; the rest are under known gaps in [SECURITY](SECURITY.md) |

## Not tested

- **Any real phone or emulator**, native builds, camera, GPS, push, pedometer
- Real Razorpay, MSG91, a real mail provider (SMTP is tested against a local server only), Resend, Daily.co, Claude, S3, OSRM or Redis. No accounts were available, so these connections have never made a real call
- Docker images, the CI pipeline, the backup and restore scripts. Docker and the MongoDB tools are not on the development computer
- Load, outside penetration testing, screen readers
- There are no automated tests for the two front ends

## Needs you

| Needed | For |
|---|---|
| A logo and domain | The name is Glocal Health; a logo and a real domain are still needed |
| Razorpay, MSG91 (with DLT approval) and an SMTP mailbox | Payments, sign-in codes, reports by email and recovery. **Without MSG91 nobody can sign in by phone in production** |
| Anthropic, Daily.co, map tile and S3 accounts | AI answers, video, maps, files |
| Expo, Apple and Google developer accounts | Phone builds and push |
| A pathologist | Sign every report; approve reference ranges, the box temperature range and report wording |
| A lawyer | Privacy notice, terms, data protection review |
| Your laboratories, prices, doctors and slots | Replace the demo data |

## Next

1. Build the app for real phones and test it on them.
2. Connect Razorpay and MSG91 in test mode.
3. Add a second factor to staff sign-in.
4. Link Apple Health and Health Connect; add barcode scanning and background location for collectors.
5. Add automated browser tests and run a load test.
