# Project structure

One repository with npm workspaces.

```
packages/shared        Rules used by every app: statuses, permissions, money and date helpers, validation schemas
apps/api               Express API, live updates, background jobs, MongoDB through Prisma
  prisma/              schema.prisma, setup (indexes and rules), seed
  src/core.ts          Settings, logging, database, errors, cache, encryption keys, alerts
  src/auth.ts          Codes, sessions, permissions, rate limits, access to family members
  src/integrations.ts  Every outside service, one function each
  src/storage.ts       Encrypted files on disk or in an S3-compatible bucket
  src/jobs.ts          Queue worker, reminders, retention, account deletion
  src/services/        Bookings, payments, reports, tracking, notifications, health score, AI
  src/routes/          HTTP endpoints, grouped by who uses them
  test/                Unit and workflow tests
apps/admin             Staff website (React, Vite)
  src/lib.ts           Session, requests, live updates
  src/ui.tsx           The component set every page uses
  src/pages/           dashboard, bookings, live, clinical, people, catalog, system
apps/mobile            Customer and collector app (Expo, React Native)
  src/app/             Screens; the folder path is the route
  src/ui/  src/lib/    Components; API client, session, cart, live updates
infra/                 Dockerfiles, compose, web server settings, backup scripts
.github/workflows/     CI
docs/                  This folder
```

## Decisions worth knowing

- **One set of rules.** The booking lifecycle, prices and form validation live in `packages/shared`. The API enforces them, and the apps use the same code to show the right buttons and errors.
- **Money is in paise** (whole numbers). Times are stored in UTC and shown in India time.
- **The API decides every price.** The app sends what to book and the total it displayed. If the total has changed, the API refuses and the app shows the new one.
- **MongoDB is also the job queue.** A job is saved in the same transaction as the change that caused it, so a crash cannot lose a refund or a notification. Any number of API processes can share the queue.
- **Redis is optional** with one API process and required with more.
- **Collectors use the mobile app**, with their own screens. All other staff use the admin website.
- **The catalogue pages are described by data.** To add a field, change the schema in `packages/shared/src/schemas.ts`, the Prisma schema, and one line in `apps/admin/src/pages/catalog.tsx`.
