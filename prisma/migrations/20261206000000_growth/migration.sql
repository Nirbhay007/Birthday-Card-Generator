-- Growth round (ADDITIVE ONLY):
--   * BirthdayPage.openAlertSentAt: the "they opened it" email to the creator
--     is claimed once per card.
--   * BirthdayPage.nudgeSentFor: year of the birthday the day-before nudge
--     went out for (one per birthday).
--   * PassRedemption: cards raised to Premiere by a Birthday Pass
--     (PremiumOrder tier 'pass'), unique per (orderId, pageId).
--
-- Every new column is nullable (metadata-only on Postgres 11+, no rewrite);
-- the new table is standalone. Safe to re-run (IF NOT EXISTS).
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Apply 20261201000000_premium_revamp and 20261205000000_hardening first.
-- Do NOT run `prisma db push` against production.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "openAlertSentAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "nudgeSentFor" INTEGER;

CREATE TABLE IF NOT EXISTS "PassRedemption" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PassRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PassRedemption_orderId_pageId_key"
    ON "PassRedemption" ("orderId", "pageId");
CREATE INDEX IF NOT EXISTS "PassRedemption_orderId_idx"
    ON "PassRedemption" ("orderId");

COMMIT;
