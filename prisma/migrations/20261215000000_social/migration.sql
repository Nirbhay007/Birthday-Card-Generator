-- v3 reaction replay and live party (ADDITIVE ONLY):
--   * BirthdayPage.reactionAsk / reactionAdultAt / reactionMax / partyOff:
--     the owner's reaction request (with the "18 or older" attestation and
--     how many people may record, NULL = 1) and the live-party switch.
--   * Reaction: one row per reaction video the recipient chose to send. The
--     bytes live in the private REACTIONS bucket; the row is the consent
--     record (consentVersion, createdAt) and drives expiry (30 days),
--     the day-23 reminder and deletion. Deleted with its card (CASCADE).
--
-- Every new column is nullable (metadata-only on Postgres 11+, no rewrite).
-- Safe to re-run (IF NOT EXISTS).
--
-- Production does not use `prisma migrate`: apply this file manually in the
-- Supabase SQL editor or with psql, BEFORE deploying the code that ships with
-- it (Prisma selects every scalar column, so new code fails on the old schema).
-- Apply 20261212000000_scenes first. Do NOT run `prisma db push` against
-- production.

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "BirthdayPage"
    ADD COLUMN IF NOT EXISTS "reactionAsk" BOOLEAN,
    ADD COLUMN IF NOT EXISTS "reactionAdultAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "reactionMax" INTEGER,
    ADD COLUMN IF NOT EXISTS "partyOff" BOOLEAN;

CREATE TABLE IF NOT EXISTS "Reaction" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "ticketNonce" TEXT NOT NULL,
    "deleteTokenHash" TEXT NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'uploading',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "notifiedAt" TIMESTAMP(3),
    "watchedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deleteReason" TEXT,
    CONSTRAINT "Reaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Reaction_pageId_fkey" FOREIGN KEY ("pageId")
        REFERENCES "BirthdayPage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Reaction_storageKey_key"
    ON "Reaction" ("storageKey");
CREATE UNIQUE INDEX IF NOT EXISTS "Reaction_ticketNonce_key"
    ON "Reaction" ("ticketNonce");
CREATE INDEX IF NOT EXISTS "Reaction_pageId_createdAt_idx"
    ON "Reaction" ("pageId", "createdAt");
CREATE INDEX IF NOT EXISTS "Reaction_status_expiresAt_idx"
    ON "Reaction" ("status", "expiresAt");

COMMIT;
