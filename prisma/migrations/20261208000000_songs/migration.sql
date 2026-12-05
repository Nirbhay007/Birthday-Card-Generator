-- v3 "Their song" (ADDITIVE ONLY):
--   * BirthdayPage.songUrl / songInfo: the published take of the card's song
--     (same-origin audio path and its display info). NULL means no song.
--   * PremiumOrder.songId: the Song a tier 'song' payment unlocks.
--   * Song, SongTake, SongUsage: standalone tables (no foreign keys, so
--     deleting a card never races a render in flight; the cleanup cron removes
--     songs and their files itself).
--
-- Every new column is nullable or has a constant default (metadata-only on
-- Postgres 11+, no rewrite); the new tables are standalone. Safe to re-run
-- (IF NOT EXISTS).
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Apply 20261207000000_editions first. Do NOT run `prisma db push` against
-- production.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "songUrl" TEXT,
    ADD COLUMN IF NOT EXISTS "songInfo" JSONB;

ALTER TABLE "PremiumOrder"
    ADD COLUMN IF NOT EXISTS "songId" TEXT;

CREATE INDEX IF NOT EXISTS "PremiumOrder_songId_idx"
    ON "PremiumOrder" ("songId");

CREATE TABLE IF NOT EXISTS "Song" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "orderId" TEXT,
    "brief" JSONB,
    "lyrics" JSONB,
    "lyricsVersion" INTEGER NOT NULL DEFAULT 0,
    "draftsUsed" INTEGER NOT NULL DEFAULT 0,
    "takesAllowed" INTEGER NOT NULL DEFAULT 2,
    "publishedTakeId" TEXT,
    "ipHash" TEXT,
    "consentAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "readyEmailAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Song_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Song_orderId_key"
    ON "Song" ("orderId");
CREATE INDEX IF NOT EXISTS "Song_pageId_idx"
    ON "Song" ("pageId");
CREATE INDEX IF NOT EXISTS "Song_status_updatedAt_idx"
    ON "Song" ("status", "updatedAt");
CREATE INDEX IF NOT EXISTS "Song_ipHash_createdAt_idx"
    ON "Song" ("ipHash", "createdAt");

CREATE TABLE IF NOT EXISTS "SongTake" (
    "id" TEXT NOT NULL,
    "songId" TEXT NOT NULL,
    "n" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "spec" JSONB,
    "provider" TEXT,
    "providerRef" TEXT,
    "audioKey" TEXT,
    "lyricsKey" TEXT,
    "durationMs" INTEGER,
    "timing" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "errorCode" TEXT,
    "costMicros" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "SongTake_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SongTake_songId_n_key"
    ON "SongTake" ("songId", "n");
CREATE INDEX IF NOT EXISTS "SongTake_status_leaseUntil_idx"
    ON "SongTake" ("status", "leaseUntil");

CREATE TABLE IF NOT EXISTS "SongUsage" (
    "day" TEXT NOT NULL,
    "drafts" INTEGER NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "musicMs" INTEGER NOT NULL DEFAULT 0,
    "llmMicros" INTEGER NOT NULL DEFAULT 0,
    "pausedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SongUsage_pkey" PRIMARY KEY ("day")
);

COMMIT;
