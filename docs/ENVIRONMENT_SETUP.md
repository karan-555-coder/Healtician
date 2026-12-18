# Environment setup

## Local

Follow "Start it" in the [README](../README.md). No settings are needed: every one has a development default. To change some, copy `apps/api/.env.example` to `apps/api/.env`. That file explains each setting.

### Database

The API uses MongoDB. Set `DATABASE_URL` in `apps/api/.env` to your Atlas address, with the database name before the `?`:

```
DATABASE_URL="mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/healthician?retryWrites=true&w=majority"
```

- Write a `@`, `:`, `/`, `?`, `#` or `%` in the password as its code, such as `%40` for `@`.
- If the API cannot connect, allow your computer's IP address in Atlas under Network Access.
- After changing the address or password, restart the API.

Then run `npm run setup` once. Demo data takes about three minutes on Atlas. To start again with clean demo data, delete the `healthician` database in Atlas and run it again.

To work offline, leave `DATABASE_URL` out and run `npm run db:start` in its own terminal. It downloads MongoDB the first time and keeps its data in `.data/mongodb`.

The tests never use `DATABASE_URL`. They start an empty MongoDB of their own on port 27028.

### Windows database crash

This affects only `npm run db:start` and the tests. If MongoDB stops with `0xC0000005` or `3221225477`, the Visual C++ runtime on the computer is too old. Install the current x64 version from <https://aka.ms/vc14/vc_redist.x64.exe> and try again.

On the computer this was built on, that runtime dates from 2018. As a temporary fix, three Microsoft runtime files were copied into `.data/mongodb-binaries`. Deleting that folder removes them.

## Web preview of the app

In `apps/mobile`, `npm run build:web` and then `npm run serve:web` serve a built copy on port 8081. <http://localhost:8081/check> links every part with the demo logins. Both are for your own computer only: never deploy that server or page.

## On a phone

1. Put the phone and the computer on the same Wi-Fi.
2. Run `npm run dev:mobile` and scan the code with Expo Go, or use a development build.
3. The app finds the API at the same address as the development server, on port 4000. To use another address, set `EXPO_PUBLIC_API_URL`, for example `http://192.168.1.20:4000`.
4. If nothing loads, let Node through the computer's firewall.

Payment and file pages open from `PUBLIC_API_URL`. Set it to the same address, because `localhost` on a phone means the phone.

Expo Go cannot receive push notifications or read Apple Health and Health Connect. Those need a development build.

## Settings by app

| App | Setting | Default |
|---|---|---|
| API | see `apps/api/.env.example` | development defaults |
| Admin | `VITE_API_URL` (fixed when you build) | `http://localhost:4000` |
| Mobile | `EXPO_PUBLIC_API_URL` (fixed when you build) | same host, port 4000 |
| Docker | see `infra/.env.example` | none for secrets |

Anything in a `VITE_` or `EXPO_PUBLIC_` setting is visible to users. Never put a key there.

## Outside services

Each one is off until its settings are present. The admin dashboard shows what is connected.

| Service | Settings | Where to get them | Without it |
|---|---|---|---|
| Razorpay (payments, refunds) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay dashboard. Add the webhook `PUBLIC_API_URL/webhooks/razorpay` | Demo: sandbox page. Production: cash only |
| MSG91 (sign-in codes) | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | MSG91, with a DLT-approved template | Demo: code on screen. Production: sign-in by phone is off, sign-in by email still works |
| Email (reports, recovery) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Any SMTP server. For Gmail: `smtp.gmail.com`, 587 and an app password | No reports by email, no email recovery |
| Resend (instead of SMTP) | `RESEND_API_KEY`, `EMAIL_FROM` | Resend, with a verified domain | Used only when `SMTP_HOST` is empty |
| Brevo (instead of SMTP) | `BREVO_API_KEY`, `EMAIL_FROM` | Brevo, with EMAIL_FROM's address verified under Senders. Free for 300 emails a day | Sends over HTTPS, so it works on Render's free plan, which blocks mail ports. Used before SMTP when set |
| Daily.co (video calls) | `DAILY_API_KEY` | Daily dashboard | Joining says video is not connected |
| Claude (report explanations, Wellio) | `ANTHROPIC_API_KEY`, `AI_MODEL` | <https://platform.claude.com> | Rule-based answers, labelled as such |
| S3-compatible storage | `S3_*` | Any provider; create a private bucket | Encrypted files on local disk |
| OSRM (road distance) | `OSRM_URL` | Your own server | Straight-line estimate |
| Expo push | `EXPO_ACCESS_TOKEN` (optional) | Expo account | Push works without the extra check |
| Alerts | `ALERT_WEBHOOK_URL` | A Slack-style incoming webhook | Failures appear only in the log |
