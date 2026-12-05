-- v3 story scenes (ADDITIVE ONLY):
--   * BirthdayPage.bornOn / bornTime / bornPlace / bornLat / bornLon / bornTz:
--     optional birth details for the night-sky scene. bornTime is 'HH:MM' at
--     the birthplace, bornLat/bornLon are rounded to 0.1 degrees, bornTz is
--     an IANA zone. All NULL when the owner adds nothing; the owner can clear
--     them at any time and the cleanup cron clears them with a free card's
--     photos.
--   * Photo.takenYear / takenMonth / caption: the memory lane's dates and
--     captions (caption is plain text, at most 80 characters).
--
-- Every new column is nullable (metadata-only on Postgres 11+, no rewrite).
-- Safe to re-run (IF NOT EXISTS). Independent of the other v3 migrations.
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Do NOT run `prisma db push` against production.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "bornOn" DATE,
    ADD COLUMN IF NOT EXISTS "bornTime" TEXT,
    ADD COLUMN IF NOT EXISTS "bornPlace" TEXT,
    ADD COLUMN IF NOT EXISTS "bornLat" DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS "bornLon" DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS "bornTz" TEXT;

ALTER TABLE "Photo"
    ADD COLUMN IF NOT EXISTS "takenYear" INTEGER,
    ADD COLUMN IF NOT EXISTS "takenMonth" INTEGER,
    ADD COLUMN IF NOT EXISTS "caption" TEXT;

COMMIT;
