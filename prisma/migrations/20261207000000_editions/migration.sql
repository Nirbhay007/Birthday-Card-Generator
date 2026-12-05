-- v3 openings (ADDITIVE ONLY):
--   * BirthdayPage.edition: how the card opens (popup | foil | plane |
--     stardust). NULL means the Gift box, so every existing card is unchanged.
--   * BirthdayPage.fromPlace / toPlace: the two cities of a Paper plane
--     opening, stored as a JSON snapshot built from the city catalogue
--     ({"id":"g1275339","n":"Mumbai","cc":"IN","lat":19.07,"lng":72.88}),
--     never free text. Cleared whenever the opening is not 'plane'.
--
-- Every new column is nullable (metadata-only on Postgres 11+, no rewrite).
-- Safe to re-run (IF NOT EXISTS).
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Apply 20261206000000_growth first. Do NOT run `prisma db push` against
-- production.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "edition" TEXT,
    ADD COLUMN IF NOT EXISTS "fromPlace" TEXT,
    ADD COLUMN IF NOT EXISTS "toPlace" TEXT;

COMMIT;
