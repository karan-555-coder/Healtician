# Deployment guide

## Shape

```
 phones ──┐                       ┌── API process ──┐
          ├─ HTTPS load balancer ─┤                 ├── MongoDB Atlas (with point-in-time recovery)
 admin ───┘                       └── API process ──┘── Redis
   │                                     │
   └─ static site + CDN                  ├── private S3 bucket (files already encrypted)
                                         └── Razorpay, MSG91, SMTP, Daily.co, Claude, Expo push
```

Any host that runs containers works. Keep the database, files and API in an Indian region (for example AWS `ap-south-1`), so health data stays in the country unless your lawyer says otherwise. Claude, Daily.co and Expo process data elsewhere, which your privacy notice must say.

- Run at least two API processes, each with `REDIS_URL`. The load balancer must support WebSockets and sticky sessions, because the live connection can start as ordinary requests.
- `NODE_ENV` must not be `development`. The built API treats an unset value as production.
- Set `TRUST_PROXY` to the number of proxies in front of the API.
- The database should not be reachable from the internet.

## One machine with Docker

Good for staging or a small start. Put an HTTPS proxy such as Caddy in front; phones refuse plain HTTP in store builds.

```bash
cd infra
cp .env.example .env          # fill in the required lines
docker compose up -d --build
docker compose logs -f api
```

The database is not part of it: put the address of your MongoDB in `DATABASE_URL`. It must be a replica set, which Atlas always is, and Atlas must allow the server's IP address under Network Access. This starts Redis, a one-off database setup job, the API (4000) and the admin site (8080). The first super admin comes from `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. Sign in, then add the laboratories, tests, slots, staff and doctors.

> The images have not been built yet, because the development computer has no Docker. The same install, build and start steps were run by hand. See [DEVELOPMENT_STATUS](DEVELOPMENT_STATUS.md).

## One service on Render

The API also serves the admin website at `/admin` and the web app at `/` when both are built beside it. One Render web service then runs everything:

| Setting | Value |
|---|---|
| Build command | `npm ci --include=dev && npm run build -w @glocal-health/api && npm run build -w @glocal-health/admin && npm run build:web -w @glocal-health/mobile` |
| Start command | `npm run start -w @glocal-health/api` |
| Health check path | `/ready` |
| Environment | `ADMIN_BASE=/admin/`, and `VITE_API_URL`, `EXPO_PUBLIC_API_URL` and `PUBLIC_API_URL` all set to the service's own address. `NODE_VERSION=24` |

Phones running the native app still need `EXPO_PUBLIC_API_URL` set to that address when the app is built.

## Releasing

1. CI passes (type checks, tests against MongoDB, builds, images).
2. Take a backup.
3. Run the `migrate` image once. It also creates any new roles and permissions. Then add a pathologist under Staff: without one, no report can be published. Demo phlebotomists are not created in production: set the pincodes each laboratory serves under Laboratories, then add your own collectors under Staff with the pincodes they cover. It adds collections and indexes but never changes stored rows. Keep the running version working: add fields first, remove them in a later release.
4. Replace API processes one at a time. `/ready` answers only when the database and Redis do. On stop, a process finishes its current requests.
5. Publish the admin site. Build it with the right `VITE_API_URL`.

To go back, run the previous API image. The database setup only adds things, so the previous version keeps working.

## Mobile app

```bash
cd apps/mobile
npx eas-cli build --platform all --profile production
npx eas-cli submit --platform all
```

You need an Expo account, an Apple developer account and a Google Play account. Before the first build, set your own app name, icons, bundle identifiers and `EXPO_PUBLIC_API_URL`. Both stores ask for a privacy policy, health data answers and a way to delete the account, which is under Profile, Privacy.

## Monitoring

- **Logs** are one JSON object per line on standard output. Send them to your host's log service (CloudWatch, Loki, Datadog). Phone numbers, emails, codes, passwords and link tokens are removed first. Every request has an ID.
- **Alerts.** Set `ALERT_WEBHOOK_URL`. The API posts a short message for an unexpected error or a job that failed for good, at most once in 5 minutes per kind, and without personal data.
- **Uptime.** Check `/ready` every minute from outside.
- **Watch:** the share of 5xx answers, response time, database connections, and failed jobs (shown on the admin dashboard).

## Backup and recovery

Use your database provider's point-in-time recovery as the first line, with at least 7 days. Also keep an independent copy:

```bash
DATABASE_URL=... BACKUP_PASSPHRASE=... infra/backup.sh /backups        # nightly, from a scheduler
TARGET_DATABASE_URL=... BACKUP_PASSPHRASE=... infra/restore.sh file.archive.enc   # into an empty cluster
```

- Store the copies in another account with a lifecycle rule, for example deleted after 30 days. Turn on versioning for the file bucket.
- Keep `DATA_ENCRYPTION_KEY` and `BACKUP_PASSPHRASE` in a separate vault. Without them, reports and backups are unreadable.
- After a restore, carry out again any account deletion completed since the backup. The audit log lists them as `account.erased`.
- Practise a restore every three months and write down how long it took.
