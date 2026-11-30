-- Premium revamp (ADDITIVE ONLY): plan ladder (free / vip / premiere / group),
-- Premiere inputs (midnight reveal, voice note, secret gift), open receipt
-- timestamps, grant idempotency, universe recipient binding, and hideable
-- group wishes.
--
-- Existing rows keep their current values: every new column is nullable or
-- has a safe default. `BirthdayPage.plan` stays NULL on legacy cards, which
-- src/lib/entitlements.js derives from isVip / isVipPro / isGroup.
--
-- Production does not use `prisma migrate` (see earlier migrations): apply
-- this file manually (psql / Supabase SQL editor) or with `npx prisma db push`.
-- Safe to re-run.
--
-- DEPLOYMENT ORDER: this MUST be applied to production BEFORE deploying the
-- code that ships with it. Prisma selects every scalar column by default, so
-- new code fails against the old schema.

ALTER TABLE "BirthdayPage" ADD COLUMN IF NOT EXISTS "plan" TEXT;
ALTER TABLE "BirthdayPage" ADD COLUMN IF NOT EXISTS "revealAt" TIMESTAMP(3);
ALTER TABLE "BirthdayPage" ADD COLUMN IF NOT EXISTS "voiceUrl" TEXT;
ALTER TABLE "BirthdayPage" ADD COLUMN IF NOT EXISTS "secretGift" TEXT;
ALTER TABLE "BirthdayPage" ADD COLUMN IF NOT EXISTS "firstViewedAt" TIMESTAMP(3);
ALTER TABLE "BirthdayPage" ADD COLUMN IF NOT EXISTS "candleBlownAt" TIMESTAMP(3);

ALTER TABLE "PremiumOrder" ADD COLUMN IF NOT EXISTS "grantedAt" TIMESTAMP(3);
ALTER TABLE "PremiumOrder" ADD COLUMN IF NOT EXISTS "boundTo" TEXT;

ALTER TABLE "GroupWish" ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false;
