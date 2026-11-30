# Browser QA suite

One command, local-only.

```bash
npm run qa
```

That command:

1. Starts Postgres 16 in Docker on `127.0.0.1:5433` (data is ephemeral).
   If something already listens on that port, Docker is skipped (see
   "Without Docker" below).
2. Regenerates the Prisma client against the local database.
3. Starts Next dev on `127.0.0.1:3100` with `NEXT_DIST_DIR=.next-qa`.
4. Pushes the schema, wipes the QA tables, and runs the Playwright suite,
   including the real Razorpay test-mode spec when a test key pair is present.

The developer's `.env` is never used for production writes: `qa/env.js` forces
the QA database URL and blanks `R2_*`, `RESEND_API_KEY`, and
`BLOB_READ_WRITE_TOKEN`. It does auto-detect a Razorpay *test* key pair
(`rzp_test_...`) from the gitignored `.env` or explicit `QA_RAZORPAY_*` env, so
the real test-mode checkout runs by default. Live keys are ignored and rejected
under explicit opt-in. It refuses to run against a non-local DB host unless
`QA_ALLOW_REMOTE=1` is set for a dedicated QA database.

## Without Docker

`npm run qa` checks the QA database port first. When anything already accepts
connections on `127.0.0.1:5433` it uses that and skips Docker; otherwise it
starts the Docker container. Overrides:

| Env | Effect |
| --- | --- |
| `QA_SKIP_DOCKER=1` | Never touch Docker; assume the database is reachable |
| `QA_FORCE_DOCKER=1` | Always run `docker compose up` (old behaviour) |
| `QA_DATABASE_URL=...` | Use another *local* Postgres (still wiped every run) |

Any local Postgres works. With no Postgres installed at all, an in-memory
PGlite socket server is enough (it accepts any user/password/database):

```bash
# once, outside the repo (it is not a project dependency)
mkdir -p /tmp/qa-pg && cd /tmp/qa-pg && npm init -y && npm i @electric-sql/pglite @electric-sql/pglite-socket
./node_modules/.bin/pglite-server --db=memory:// --port=5433 --max-connections=40
# then, in the repo
npm run qa
```

PGlite runs every connection on one backend, so named prepared statements
from different Prisma clients would collide (`prepared statement "s0" already
exists`). The default QA URL therefore carries `pgbouncer=true`, which makes
Prisma use unnamed statements; it is harmless on the Docker Postgres. Restart
the PGlite server if an older run (without that flag) left statements behind.

## Useful commands

| Command | What it does |
| --- | --- |
| `npm run qa` | Full suite (includes Razorpay test mode when test keys exist) |
| `npm run qa:smoke` | `@smoke` subset |
| `npm run qa:critical` | `@critical` subset |
| `npm run qa:razorpay` | Razorpay test-mode spec only (auto-loads test keys) |
| `npm run qa:ui` | Playwright UI mode |
| `npm run qa:headed` | Headed Chromium |
| `npm run qa:setup` | Docker + Prisma + schema only |
| `npm run qa:db` | Start the QA database without running tests |
| `npm run qa:db:stop` | Stop the container and drop its data volume |
| `npm run qa:report` | Open the last HTML report |

After `npm run qa:db`, you can run subsets directly:

```bash
npm run qa:setup
npx playwright test e2e/share-tracking.spec.js
```

## What is covered

- Public pages, OG image, robots, and 404s.
- Three-step free card creation, validation, edit-token storage, success modal,
  clipboard copy, and creator ownership.
- Gift reveal, candles (mic + tap fallback), love dedupe, view dedupe, photo
  caps, preview no-op, and owner-only tools.
- Share tracking: creator modal + footer, channel/source rows, 6-hour/session
  dedupe, new-session counting, preview skip, legacy counter reconciliation.
- Photo upload: the real form UI with `/api/upload` mocked at the network
  boundary, plus upload API validation (missing/unsupported/oversized).
- VIP card checkout in test mode, VIP photo cap, customizer save, premium
  universe checkout in test mode, and a seeded paid magic link.
- API contracts: create/edit auth, view/love/share endpoints, stats auth,
  support tracking, and cleanup retention.
- Analytics CLI JSON: event-time shares, channel/source rows, legacy counter,
  the `monetization` section (paid orders by tier × currency, ladder funnels),
  and a clear message (exit 1, nothing on stdout) when there is no database.
- Pricing ladder (`pricing.spec.js`): SSR prices from `src/lib/pricing.js`, no
  fake ratings / "% OFF" / strike-through MRP, plan order on phone and desktop,
  the feature matrix, plan-intent CTAs, legal pages in the sitemap.
- Premiere (`premiere.spec.js`): step-3 midnight switch, secret gift and a real
  voice note (fake mic), test-mode Premiere purchase, sealed countdown (HTML
  and API), reveal after midnight, candles, secret gift, the owner's open
  receipt, pay-the-difference upgrades and `already_included`.
- Entitlements API (`entitlements-api.spec.js`): grants only move up, free-card
  gating in `GET /api/birthday/[id]`, owner block, candle stamp, Premiere-only
  delivery (legacy VIP kept), SVG/voice uploads, group-wish moderation, track
  amounts.
- Phone UX (`mobile-ux.spec.js`, Pixel 7): hero name never in a URL, sticky
  create bar, no overflow at 360px, fields never under the sticky action bar,
  Escape closes the post-create sheet, server-rendered gift gate, no audio or
  card fetch before/for recipients, CLS < 0.05 with the h1 as LCP.

Tags: `@smoke`, `@critical`; `@mobile` runs on both projects, `@mobile-only`
runs only on Pixel 7.

## Razorpay test-mode coverage

`npm run qa` automatically loads a *test* key pair from the gitignored `.env`
(keys named `RAZORPAY_KEY_ID`/`NEXT_PUBLIC_RAZORPAY_KEY_ID` and
`RAZORPAY_KEY_SECRET`). To run just that flow:

```bash
npm run qa:razorpay
```

You can also pass the pair explicitly; this wins over `.env`:

```bash
QA_ALLOW_RAZORPAY=1 \
QA_RAZORPAY_KEY_ID=rzp_test_... \
QA_RAZORPAY_KEY_SECRET=... \
npm run qa:razorpay
```

Only key IDs starting with `rzp_test_` are used. Live keys (`rzp_live_...`) are
ignored by the default run and rejected when `QA_ALLOW_RAZORPAY=1` is set.
`QA_ALLOW_RAZORPAY=0` disables Razorpay even when test keys are present, for a
keyless/offline run. The spec creates real test-mode orders (no money moves),
asserts the hosted payment UI rendered, and verifies a signed test payment end
to end: DB order paid, card VIP unlocked, and magic link unlocked. The final
card/UPI entry inside Razorpay's hosted modal is still a manual step. Never
commit the key secret; `.env` is gitignored and stays local.

Because the default run creates real test-mode orders when keys are configured,
it needs network access to Razorpay. Use `QA_ALLOW_RAZORPAY=0` offline.

## Deliberately manual

The default suite covers the failure-safe path (test-mode unlock) and the paid
magic link. The Razorpay spec (included by default when test keys are
configured) covers real order creation, hosted checkout rendering, and signed
verification. Entering a test card or UPI ID inside Razorpay's hosted modal
remains a human step. No test ever writes to live R2, Resend, or a production
database.

## Artifacts

Failures keep traces, screenshots, and video under `test-results/`; the HTML
report is written to `playwright-report/` and opened with `npm run qa:report`.
