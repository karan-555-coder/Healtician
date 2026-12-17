# Security and privacy

This describes what the code does. **It is not a compliance statement.** No lawyer, auditor or penetration tester has reviewed the system. Get a Digital Personal Data Protection Act review and an outside security test before you store real patients' data.

## Protections

| Area | What happens |
|---|---|
| Sign-in | 6-digit codes, stored as hashes, with an expiry, limited attempts and a wait between requests. Office staff and doctors must use a password (scrypt, at least 12 characters); a phone code is refused. Collectors use a phone code |
| Account takeover | Changing the phone number, or confirming an email for recovery, needs a code from the current phone as well as the new contact |
| Sessions | 15-minute access tokens. Refresh tokens change on every use and are stored as hashes. Reusing an old one ends the session. People can see and end their sessions |
| On the phone | Tokens are kept in the system keychain (the browser preview of the app uses local storage). On the admin site the access token stays in memory and the refresh token ends with the tab |
| Report signing | Only a pathologist can sign. The person who entered or submitted the results cannot sign them, and administrators cannot sign at all |
| Permissions | Checked on every request from the role in the database. Role changes and suspensions take effect within 20 seconds, live connections included |
| Family data | Each request checks the family member. Another adult's data needs their own acceptance, and they can withdraw it |
| Collectors | See only their own jobs. They need the customer's visit code to finish a collection; five wrong codes block it until operations sends a new one. Finished jobs disappear after a day |
| Doctors | See shared reports only until a week after the appointment |
| Files | Encrypted with AES-256-GCM before storage. Opened through signed links that expire. File type is checked by content |
| Report sharing | Random links with an expiry and a view count, which the owner can withdraw |
| Reports by email | Sent only to a confirmed address whose owner may see that person's results. The PDF is encrypted (AES-256) and opens with the patient's date of birth. Unencrypted mail connections are refused |
| Payments | Prices come from the server. Razorpay signatures are verified, repeated webhooks are ignored, refunds cannot exceed the payment. Card details never reach this system |
| AI | Runs on the server, only with consent from the person asking and from the owner of the report, without name, phone or address. Emergencies are caught before any AI. It is told not to diagnose or prescribe. Written remarks on a report are never sent, because they can contain names. The same rules cover the fallback model |
| Input | Every body is validated. Queries use parameters. Sign-in, upload, chat and booking have their own rate limits |
| Audit log | Staff actions and sign-ins. The API can only add rows. Someone with the database password could still change them, so give that password to few people |
| Browser | Strict security headers on the API and the admin site |

The database address holds a password with full access. Keep it only in `.env` or your host's secret store, allow only your servers' IP addresses in Atlas, and give the API its own user with "read and write" on the `healthician` database instead of an Atlas administrator.

## Personal data

- **Consent** for health data, AI and offers is asked separately, recorded with a version and time, and can be withdrawn.
- **Download:** Profile, Privacy gives a copy of everything held.
- **Deletion:** takes effect after a waiting period in which the person can cancel. It removes reports, files, health data, chats and addresses. Booking and payment rows stay without personal details, for tax records.
- **Retention:** collector location 7 days, sign-in codes 2 days, ended sessions 30 days. Decide your own period for reports with your laboratory; none is set.

## Known gaps

- A signed-in person can learn whether a phone number or email already has an account, for example by trying to change to it. Requests are limited to 10 an hour.
- Someone who knows a phone number can use up the guesses on its current sign-in code. The owner can ask for a new one after 30 seconds, up to 6 an hour.
- The password on an emailed report is a date of birth. It stops a casual reader, not someone who knows the patient or tries every date.
- Audit entries keep IP addresses, also after an account is deleted.
- Staff sign-in has no second factor. Add one, or put the admin site behind single sign-on, before launch.
- Uploaded prescriptions are not scanned for viruses.
- Health fields in the database rely on your provider's disk encryption. Only files are encrypted by the application.
- The map loads tiles from OpenStreetMap, whose public server is not meant for heavy use. Use a paid tile service in production.
- `npm audit` reports 9 issues (3 high). They are in build tools (Prisma's command line, Expo's fingerprint tool) and in the selector parser inside `react-native-svg`, which this app gives no outside input. The offered fixes would downgrade those packages. Check again before launch.

## Before launch

- [ ] New `APP_SECRET` and `DATA_ENCRYPTION_KEY`, kept in a secret store, with a separate copy of the second
- [ ] `DEMO_MODE=false` and no demo accounts (seed with `SEED_DEMO=false` into a new database)
- [ ] HTTPS everywhere, `CORS_ORIGINS` limited to your admin address, `TRUST_PROXY` correct
- [ ] Second factor for staff; each person has their own account and the smallest role
- [ ] Doctors' registration numbers and laboratories' accreditation checked against the official registers
- [ ] Reference ranges approved by your laboratory's pathologist. The seeded ones are general teaching values
- [ ] Privacy notice, terms, grievance contact and data agreements with every provider
- [ ] Restore practised, alerts tested, outside penetration test done

## Reporting a problem

Set a security contact address here before launch. If a key leaks, replace it at the provider first. Changing `APP_SECRET` signs everyone out and cancels all links. Changing `DATA_ENCRYPTION_KEY` makes existing files unreadable, so files must be re-encrypted first; there is no tool for that yet.
