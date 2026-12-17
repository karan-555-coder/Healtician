# Healthician

A diagnostics and wellness platform: book lab tests and scans, follow the sample collector live, read reports, track health, talk to doctors. It has a customer and collector mobile app, an API with a MongoDB database, and an admin website for staff.

It is an independent build, inspired by the feature set of Indian diagnostics apps. It contains no code, artwork or text from any of them. The name is set in one place (`packages/shared/src/domain.ts`). **Choose your own name before launch**, because "Healthician" is close to an existing brand.

## Start it

You need Node 22.18 or newer. Docker is not needed for development.

```bash
npm install
# Put your MongoDB Atlas address in apps/api/.env, or run "npm run db:start" in another terminal to work offline
npm run setup           # once: collections and demo data
npm run dev:api         # terminal 1: http://localhost:4000
npm run dev:admin       # terminal 2: http://localhost:5173
npm run dev:mobile      # terminal 3: press w for the browser, or scan the code with Expo Go
```

For the database address and problems connecting, see [ENVIRONMENT_SETUP](docs/ENVIRONMENT_SETUP.md#database).

## Demo accounts

| Who | Where | Sign in with |
|---|---|---|
| Customer | Mobile app | `9876543210`, then the code shown on screen |
| Sample collector | Mobile app | `9000000011`, then the code shown on screen |
| Super admin | Admin website | `admin@demo.healthician.example` |
| Admin, operations, laboratory | Admin website | `manager@`, `ops@`, `lab@` at the same domain |
| Phlebotomist for one pincode in Delhi, Noida, Ghaziabad or Haryana | Mobile app | `9000` and the pincode, such as `9000201301` |
| Pathologist, signs reports | Admin website | `pathologist@` at the same domain |
| Doctor, dietitian | Admin website | `doctor@`, `diet@` at the same domain |

The staff password is `Demo-Pass-2026!`. These accounts exist only when demo data is seeded.

## Demo mode

Outside production, demo mode is on. Sign-in codes appear on screen, payments use a page marked as a sandbox, collector movement is simulated and labelled, and reports are marked "Demo data. Not a real clinical result." No outside service is contacted unless you add its key; maps load their tiles from OpenStreetMap. In production all of this is off unless you set `DEMO_MODE=true`.

## Documents

| | |
|---|---|
| [DEVELOPMENT_STATUS](docs/DEVELOPMENT_STATUS.md) | What is finished, what is not, what needs your accounts |
| [PROJECT_STRUCTURE](docs/PROJECT_STRUCTURE.md) | Where things are and why |
| [ENVIRONMENT_SETUP](docs/ENVIRONMENT_SETUP.md) | Local setup, phones, every setting |
| [API_DOCUMENTATION](docs/API_DOCUMENTATION.md) | Endpoints, errors, live events |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Tables, rules, retention |
| [DEPLOYMENT_GUIDE](docs/DEPLOYMENT_GUIDE.md) | Hosting, monitoring, backups |
| [TESTING_GUIDE](docs/TESTING_GUIDE.md) | Automated and manual checks |
| [SECURITY](docs/SECURITY.md) | Protections, known gaps, launch checklist |
