# Deploying BirthdayGen v3

Run everything from the repo root. Commands have not been run against production: check each against your setup first.
`npm run deploy:dev` shares the production database and storage, so treat a dev deploy as touching production data.

## 0. Before you start

```bash
git status --short
npx wrangler login
npx wrangler whoami
```

## 1. Push and open the PR

```bash
git push -u origin feature/premium-revamp
gh pr create --base main --title "BirthdayGen v3: songs, openings, scenes, SEO, tools" --body "Flag-gated: songs, reactions, party room, occasion cards"
```

Merge it, or deploy straight from the branch.

## 2. Back up the production database

Use the direct Postgres URL (not the Hyperdrive one).

```bash
export PROD_DB_URL='postgres://USER:PASS@HOST:5432/DBNAME'
pg_dump "$PROD_DB_URL" -Fc -f ~/birthdaygen-before-v3.dump
```

## 3. Apply the 8 migrations in order

Each file runs in a single transaction and stops on the first error. The first three come from earlier rounds: skip any already applied.

```bash
for m in 20261201000000_premium_revamp 20261205000000_hardening 20261206000000_growth 20261207000000_editions 20261208000000_songs 20261210000000_occasions 20261212000000_scenes 20261215000000_social; do
  echo "== $m"; psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 --single-transaction -f "prisma/migrations/$m/migration.sql" || break
done
npx prisma generate
```

If it stops, nothing from that file is applied. Fix it and re-run from that migration onward.

## 4. Backfill (earlier-round step, once)

Dry run first, then apply:

```bash
POSTGRES_URL="$PROD_DB_URL" node scripts/backfill-boundto.js
POSTGRES_URL="$PROD_DB_URL" node scripts/backfill-boundto.js --apply --production-ok
```

## 5. Create the Cloudflare resources

Create these even if songs and reactions stay off, because `wrangler.jsonc` references them.

```bash
npx wrangler queues create bgen-songs
npx wrangler queues create bgen-songs-dlq
npx wrangler r2 bucket create birthday-reactions
```

For the dev environment:

```bash
npx wrangler queues create bgen-songs-dev
npx wrangler queues create bgen-songs-dev-dlq
npx wrangler r2 bucket create birthday-reactions-dev
```

## 6. Set the secrets

```bash
openssl rand -hex 32 | npx wrangler secret put MEDIA_TOKEN_SECRET
openssl rand -hex 32 | npx wrangler secret put SONG_IP_SALT
```

Add `-e dev` for the dev environment. Confirm these already exist (`npx wrangler secret list`):

- Razorpay key id, key secret and webhook secret (names as in your existing setup)
- `RESEND_API_KEY`
- `ALERT_TO_EMAIL`
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_SUPPORT_WHATSAPP`

## 7. Razorpay dashboard (manual)

- Webhook events: `payment.captured` and `refund.processed`.
- International cards: enabled.

## 8. Confirm the refund policy

Find `REFUND_POLICY` in `src/lib/` and set `ownerConfirmed` to `true` once you have read the Pass and "Their song" terms.

## 9. Deploy with the three big features off

```bash
npm run deploy:cf
```

## 10. Smoke test on the live site

```bash
curl -sI https://YOUR-DOMAIN/ | head -3
curl -s https://YOUR-DOMAIN/sitemap.xml | head -5
```

On a phone: make a Free, a VIP and a Premiere card, make one real paid test order, and open a card link.

## 11. Turn features on later (each is a rebuild and deploy)

Flags are baked in at build time, so `wrangler secret put` will not switch them on.

**Songs** (needs the ElevenLabs terms confirmation first):

```bash
npx wrangler secret put ELEVENLABS_API_KEY
npx wrangler secret put ANTHROPIC_API_KEY
```

Add sample MP3s at `public/songs/samples/<genre>.mp3`, and set `SONG_PROVIDER` and `SONG_MONTHLY_MINUTES` (default 55) in the build and worker environment.

```bash
NEXT_PUBLIC_SONGS_LIVE=1 npm run deploy:cf
```

**Bot check on free lyric drafts (recommended before songs go live).** In the Cloudflare dashboard open Turnstile, add a widget for your domain (Managed or Non-interactive), then:

```bash
npx wrangler secret put TURNSTILE_SECRET_KEY
```

Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (the public site key) in the build environment. With no secret set the check is off.

**Song cost settings** (all optional). Lyrics now default to Claude Haiku and the free lyric drafts cap at 100 a day:

```bash
# SONG_LYRICS_MODEL=claude-opus-5-5   better lyrics at about 10x the cost
# SONG_DAILY_DRAFT_CAP=100            drafts a day
# SONG_DAILY_ORDER_CAP=10             songs sold a day
# SONG_MONTHLY_MINUTES=55             music minutes a month
```

You get an email when drafts reach 80% of the day's cap and when it fills. See spend and funnel at `/api/stats?token=YOUR_STATS_TOKEN` under `songs`.

**Reactions** (needs the lawyer review and a grievance contact first):

```bash
NEXT_PUBLIC_REACTIONS_LIVE=1 npm run deploy:cf
```

**Party room:**

```bash
NEXT_PUBLIC_PARTY_LIVE=1 npm run deploy:cf
```

**Occasion cards** (Christmas and New Year by 15-20 Dec, Valentine's by 20 Dec):

```bash
NEXT_PUBLIC_OCCASION_CARDS_ENABLED=1 npm run deploy:cf
```

To turn on several at once, put the flags in one command.

## 12. Search pages

Hindi, Hinglish, kids and the new family and occasion hubs stay `draft` and noindex until approved. Get a native review first; the Eid copy needs a Muslim reviewer.

## 13. Check on real devices

- iPhone: tilt on the foil card
- Android: vibration
- A low-end Android phone

## Not done

- The occasion-card free-look rule in the look carousel (only matters once the occasion flag is on).
- Domain move: update `PRODUCTION_SITES`, `NEXT_PUBLIC_EXTRA_PRODUCTION_SITES` and `NEXT_PUBLIC_SITE_URL`.
- GST with a CA.
