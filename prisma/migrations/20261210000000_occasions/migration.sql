-- v3 occasion cards (ADDITIVE ONLY):
--   * BirthdayPage.occasion: the celebration the card is for (e.g.
--     'christmas', 'diwali', 'anniversary'). NULL means a birthday card.
--   * BirthdayPage.cardLang: the greeting language ('hi'). NULL means English.
-- Both are set when the card is created and never change.
--
-- Every new column is nullable (metadata-only on Postgres 11+, no rewrite),
-- so existing cards stay birthday cards in English. Safe to re-run
-- (IF NOT EXISTS).
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Apply 20261208000000_songs first. Do NOT run `prisma db push` against
-- production.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "occasion" TEXT,
    ADD COLUMN IF NOT EXISTS "cardLang" TEXT;

COMMIT;
