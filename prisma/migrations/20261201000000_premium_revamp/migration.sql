-- Premium revamp (ADDITIVE ONLY): plan ladder (free / vip / premiere / group),
-- Premiere inputs (midnight reveal, voice note, secret gift), open receipt
-- timestamps, grant idempotency, universe recipient binding, and hideable
-- group wishes.
--
-- Existing rows keep their current values: every new column is nullable or
-- has a constant default (metadata-only on Postgres 11+, no table rewrite).
-- `BirthdayPage.plan` stays NULL on legacy cards, which
-- src/lib/entitlements.js derives from isVip / isVipPro / isGroup.
--
-- Production does not use `prisma migrate` (see earlier migrations): apply
-- this file manually in the Supabase SQL editor or with psql. Do NOT run
-- `prisma db push` against production: the older migrations do not describe
-- every production column, so db push may propose destructive changes to
-- reconcile the drift. If in doubt, review
--   npx prisma migrate diff --from-url "$PROD_URL" --to-schema-datamodel prisma/schema.prisma --script
-- first.
--
-- Locking: ADD COLUMN takes an ACCESS EXCLUSIVE lock on the table. One ALTER
-- per table inside one short transaction, with lock_timeout, means a
-- long-running read can never make card reads and payment grants queue
-- behind a waiting ALTER: the statement gives up after 3s instead. If it
-- reports "canceling statement due to lock timeout", simply run it again.
-- Safe to re-run (IF NOT EXISTS).
--
-- DEPLOYMENT ORDER: this MUST be applied to production BEFORE deploying the
-- code that ships with it. Prisma selects every scalar column by default, so
-- new code fails against the old schema.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "plan" TEXT,
    ADD COLUMN IF NOT EXISTS "revealAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "voiceUrl" TEXT,
    ADD COLUMN IF NOT EXISTS "secretGift" TEXT,
    ADD COLUMN IF NOT EXISTS "firstViewedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "candleBlownAt" TIMESTAMP(3);

ALTER TABLE "PremiumOrder"
    ADD COLUMN IF NOT EXISTS "grantedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "boundTo" TEXT;

ALTER TABLE "GroupWish"
    ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
