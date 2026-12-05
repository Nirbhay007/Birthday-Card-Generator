-- Hardening round (ADDITIVE ONLY):
--   * SupportEvent: nullable currency / sessionId / cardId / label so funnel
--     events can carry a currency, be joined per tab session and per card.
--     (`amount` on money events is now MINOR units; no data is rewritten,
--     old rows keep their old meaning.)
--   * PremiumOrder.recoverySkippedAt: the recovery sweep marks orders it ruled
--     out for good, so they stop blocking the queue.
--   * BirthdayPage (ipAddress, createdAt) index for the per-IP creation limit.
--
-- Every new column is nullable (metadata-only on Postgres 11+, no rewrite).
-- Safe to re-run (IF NOT EXISTS).
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Do NOT run `prisma db push` against production (see 20261201000000).
--
-- Locking: ADD COLUMN takes an ACCESS EXCLUSIVE lock for an instant; with
-- lock_timeout a long-running read can never make card reads queue behind a
-- waiting ALTER: the statement gives up after 3s instead (just run it again).
-- CREATE INDEX blocks writes to "BirthdayPage" while it builds; the table is
-- small enough for that to be sub-second. If it ever grows past a few million
-- rows, run the index line on its own, outside this transaction, as
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS ... (it cannot run inside BEGIN).

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "SupportEvent"
    ADD COLUMN IF NOT EXISTS "currency" TEXT,
    ADD COLUMN IF NOT EXISTS "sessionId" TEXT,
    ADD COLUMN IF NOT EXISTS "cardId" TEXT,
    ADD COLUMN IF NOT EXISTS "label" TEXT;

ALTER TABLE "PremiumOrder"
    ADD COLUMN IF NOT EXISTS "recoverySkippedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "BirthdayPage_ipAddress_createdAt_idx"
    ON "BirthdayPage" ("ipAddress", "createdAt");

COMMIT;
