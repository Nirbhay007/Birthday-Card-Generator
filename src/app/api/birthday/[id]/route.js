import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { warmOgImage } from '@/lib/og-warm';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { cleanPhotoEntries, photoMetaMap, toPhotoRows } from '@/lib/photoMeta';
import { isValidEmail, sanitizeText } from '@/lib/utils';
import { VALID_THEMES, buildClientPage, getPlan } from '@/lib/entitlements';
import { cleanRevealAt, cleanSecretGift, cleanVoiceUrl } from '@/lib/grants';
import { photoTakedownAt } from '@/lib/cardDates';
import { cleanEditionPatch } from '@/lib/editions/catalog';
import { cleanBorn, toClientBorn } from '@/lib/birthData';
import { findPlace, loadPlaces, parsePlace } from '@/lib/places';

const VALID_TRACKS = ['classic', 'rock', 'off', 'musicbox', 'strings', 'party', 'piano', 'retro', 'acoustic', 'reggae', 'techno', 'beats', 'waltz', 'lullaby', 'fanfare', 'chamber', 'marching'];

const MAX_PHOTOS = 24;

/**
 * Cards made before edit tokens existed (editToken NULL) have no owner secret,
 * so nobody can prove ownership. They are locked rather than open to anyone
 * holding the link; the UI turns this code into "contact support".
 */
const LEGACY_LOCKED = {
    success: false,
    code: 'legacy_card_locked',
    error: 'This card was made before editing links existed, so it cannot be changed from here. Contact support and we will help.',
};

/** Constant-time string comparison for the card's edit token. */
function tokensMatch(expected, provided) {
    if (typeof provided !== 'string' || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
        diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    }
    return diff === 0;
}

export async function PATCH(request, { params }) {
    try {
        const { id } = await params;
        if (!id) {
            return NextResponse.json({ success: false, error: 'Missing card ID' }, { status: 400 });
        }

        // Card edits are write traffic: cap them per network before any DB work.
        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_WRITE', `patch:${ipBucket(ip)}`))) {
            return NextResponse.json({ success: false, error: 'Too many changes at once. Wait a moment and try again.' }, { status: 429 });
        }

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
        }
        const {
            theme, music, message, cleanFree, photos,
            birthdayDate, reminderEmail, reminderPhone, remindNextYear,
            voiceUrl, revealAt, secretGift, born,
        } = body;
        // The edit token may arrive in the body (legacy callers) or the
        // x-edit-token header (same header the owner GET uses).
        const editToken = typeof body?.editToken === 'string' && body.editToken
            ? body.editToken
            : request.headers.get('x-edit-token') || '';

        // cleanFree is a read-only echo of the card's public look: it writes
        // nothing, so it needs no token (and is the one PATCH legacy cards may use).
        if (cleanFree) {
            const existing = await prisma.birthdayPage.findUnique({
                where: { id },
                select: { id: true, theme: true, music: true, isVip: true },
            });
            if (!existing) {
                return NextResponse.json({ success: false, error: 'Card not found' }, { status: 404 });
            }
            // Non-destructive: Preserve all uploaded photos and themes in DB
            // Client rendering handles free vs VIP display dynamically
            return NextResponse.json({
                success: true,
                page: {
                    id: existing.id,
                    theme: existing.theme,
                    music: existing.music,
                    isVip: existing.isVip,
                },
            });
        }

        // Ownership gate: the card ID is public (it is in the share link), so
        // edits require the secret handed to the creator at creation time.
        const ownership = await prisma.birthdayPage.findUnique({
            where: { id },
            select: {
                editToken: true, birthdayDate: true, reminderEmail: true, edition: true,
                bornPlace: true, bornLat: true, bornLon: true, bornTz: true,
            },
        });
        if (!ownership) {
            return NextResponse.json({ success: false, error: 'Card not found' }, { status: 404 });
        }
        if (!ownership.editToken) {
            return NextResponse.json(LEGACY_LOCKED, { status: 403 });
        }
        if (!tokensMatch(ownership.editToken, editToken)) {
            // The edit token lives only on the phone that made the card.
            return NextResponse.json({ success: false, error: 'To change this card, open it on the phone you made it on.' }, { status: 403 });
        }

        const updateData = {};

        if (typeof theme === 'string' && VALID_THEMES.includes(theme.trim().toLowerCase())) {
            updateData.theme = theme.trim().toLowerCase();
        }

        if (typeof music === 'string' && VALID_TRACKS.includes(music.trim().toLowerCase())) {
            updateData.music = music.trim().toLowerCase();
        }

        if (typeof message === 'string') {
            updateData.message = sanitizeText(message, 2000);
        }

        if (Array.isArray(photos)) {
            // Replace the whole gallery. Only upload-service URLs survive, plus
            // URLs this card already holds (so saving an old card's gallery
            // never drops photos stored before the host allowlist existed).
            // A bare URL (every client from before the memory lane) keeps the
            // year, month and caption the card already has for it.
            const current = await prisma.photo.findMany({
                where: { pageId: id },
                select: { url: true, takenYear: true, takenMonth: true, caption: true },
            });
            const keep = cleanPhotoEntries(photos, {
                max: MAX_PHOTOS,
                allow: new Set(current.map((row) => row.url)),
                carry: photoMetaMap(current),
            });
            updateData.photos = { deleteMany: {}, create: toPhotoRows(keep) };
        }

        // How the card opens, its two cities, and the birth details for the
        // night sky. The city list loads only when a city is named.
        const wantsPlaces = [body.fromPlaceId, body.toPlaceId, born?.placeId].some((v) => typeof v === 'string' && v);
        if (wantsPlaces) await loadPlaces();
        const edition = cleanEditionPatch(body, { findPlace, current: { edition: ownership.edition } });
        if (edition.error) {
            return NextResponse.json({ success: false, error: edition.error }, { status: 400 });
        }
        Object.assign(updateData, edition.data);

        if (born !== undefined) {
            const result = cleanBorn(born, { findPlace, current: ownership });
            if (result.error) {
                return NextResponse.json({ success: false, error: result.error }, { status: 400 });
            }
            Object.assign(updateData, result.data);
        }

        // Reminder capture happens after creation, in the success modal. The
        // same ownership token that protects theme/music edits protects this,
        // so a public card link can never sign someone else up for reminders.
        let effectiveBirthdayDate = ownership.birthdayDate;
        if (birthdayDate !== undefined) {
            if (birthdayDate === null || birthdayDate === '') {
                effectiveBirthdayDate = null;
                updateData.birthdayDate = null;
            } else {
                const parsed = new Date(birthdayDate);
                if (Number.isNaN(parsed.getTime())) {
                    return NextResponse.json({ success: false, error: 'That birthday date is not valid.' }, { status: 400 });
                }
                const now = Date.now();
                if (parsed.getTime() < now - 35 * 24 * 60 * 60 * 1000 || parsed.getTime() > now + 370 * 24 * 60 * 60 * 1000) {
                    return NextResponse.json({ success: false, error: 'Choose a birthday within the next 12 months.' }, { status: 400 });
                }
                effectiveBirthdayDate = parsed;
                updateData.birthdayDate = parsed;
            }
        }

        if (reminderPhone !== undefined) {
            const rawPhone = typeof reminderPhone === 'string' ? reminderPhone.trim() : '';
            if (rawPhone) {
                const digits = rawPhone.replace(/[^\d+]/g, '');
                if (!/^\+?\d{7,15}$/.test(digits)) {
                    return NextResponse.json({ success: false, error: 'Enter a valid phone number, or leave it blank.' }, { status: 400 });
                }
                updateData.reminderPhone = digits.slice(0, 20);
            } else {
                updateData.reminderPhone = null;
            }
        }

        // Premiere inputs: undefined leaves the saved value alone; null or ''
        // clears it; anything else goes through the same validation as create
        // (an invalid voice URL or an out-of-range reveal time stores null).
        if (voiceUrl !== undefined) {
            updateData.voiceUrl = cleanVoiceUrl(voiceUrl);
        }
        if (revealAt !== undefined) {
            updateData.revealAt = cleanRevealAt(revealAt);
        }
        if (secretGift !== undefined) {
            updateData.secretGift = cleanSecretGift(secretGift);
        }

        if (remindNextYear === false) {
            updateData.reminderOptOutAt = new Date();
        }

        if (remindNextYear === true) {
            const email = typeof reminderEmail === 'string' ? reminderEmail.trim().toLowerCase().slice(0, 255) : '';
            if (!isValidEmail(email)) {
                return NextResponse.json({ success: false, error: 'Enter a valid email for your reminder.' }, { status: 400 });
            }
            if (!effectiveBirthdayDate) {
                return NextResponse.json({ success: false, error: 'Add the birthday date so we know when to send the reminder.' }, { status: 400 });
            }
            updateData.reminderEmail = email;
            updateData.reminderOptOutAt = null;
            // A new address is a new promise: allow this year's reminder to go
            // out again. Re-saving the same address must not duplicate it.
            if (ownership.reminderEmail && ownership.reminderEmail.toLowerCase() !== email) {
                updateData.reminderSentFor = null;
            }
        } else if (reminderEmail !== undefined) {
            const email = typeof reminderEmail === 'string' ? reminderEmail.trim().toLowerCase().slice(0, 255) : '';
            if (email && !isValidEmail(email)) {
                return NextResponse.json({ success: false, error: 'Enter a valid email for your reminder.' }, { status: 400 });
            }
            updateData.reminderEmail = email || null;
            if (email) updateData.reminderOptOutAt = null;
        }

        if (Object.keys(updateData).length === 0) {
            return NextResponse.json({ success: false, error: 'No valid fields to update' }, { status: 400 });
        }

        // Single DB call — Prisma throws P2025 if record not found, caught below
        const updated = await prisma.birthdayPage.update({
            where: { id },
            data: updateData,
            include: { _count: { select: { photos: true } } },
        });

        // Bust ISR cache so VIP theme/music changes are visible immediately
        try { revalidatePath(`/b/${id}`); } catch {}

        // A theme change produces a different preview image. Render it now so
        // the next unfurl is served from R2 instead of a cold edge isolate.
        if (updateData.theme) warmOgImage(request, updated);

        // `saved` comes from the same function the card page uses, so the two never drift.
        const { clientPage } = buildClientPage(updated, { reveal: true });

        return NextResponse.json({
            success: true,
            page: {
                id: updated.id,
                theme: updated.theme,
                music: updated.music,
                isVip: updated.isVip,
                photosCount: updated._count?.photos || 0,
                hasReminder: !!updated.reminderEmail,
                birthdayDate: updated.birthdayDate,
                // Additive: the owner's saved Premiere inputs, as stored.
                plan: getPlan(updated),
                voiceUrl: updated.voiceUrl || null,
                revealAt: updated.revealAt ? updated.revealAt.toISOString() : null,
                secretGift: updated.secretGift || null,
                // The saved opening ('classic' = Gift box, even when the plan does not
                // include it yet), its two cities and the birth details, as stored.
                edition: clientPage.originalEdition,
                fromPlace: parsePlace(updated.fromPlace),
                toPlace: parsePlace(updated.toPlace),
                born: toClientBorn(updated),
                saved: clientPage.saved,
            },
        });
    } catch (error) {
        // P2025 = record not found (Prisma error code for update on missing row)
        if (error?.code === 'P2025') {
            return NextResponse.json({ success: false, error: 'Card not found' }, { status: 404 });
        }
        console.error('Update card error:', error);
        return NextResponse.json({ success: false, error: 'Failed to update card' }, { status: 500 });
    }
}

export async function GET(request, { params }) {
    try {
        const { id } = await params;
        if (!id) {
            return NextResponse.json({ success: false, error: 'Missing card ID' }, { status: 400 });
        }

        const page = await prisma.birthdayPage.findUnique({
            where: { id },
            include: {
                photos: {
                    orderBy: { order: 'asc' },
                },
            },
        });

        if (!page) {
            return NextResponse.json({ success: false, error: 'Card not found' }, { status: 404 });
        }

        // The owner (valid x-edit-token) also gets the private bits: the open
        // receipt and their saved Premiere inputs, even on a free card, so the
        // upgrade sheet can preview them. Recipients never see these.
        const ownerToken = request.headers.get('x-edit-token');
        const isOwner = !!(ownerToken && page.editToken && tokensMatch(page.editToken, ownerToken));

        // One gating implementation for the card page and this API. A Premiere
        // card stays sealed (no message, photos, voice or gift) until the
        // server's clock passes its midnight reveal; only the owner sees inside.
        const { clientPage, clientPhotos, lockedPhotosCount } = buildClientPage(page, { reveal: isOwner });

        let owner = null;
        if (isOwner) {
            owner = {
                firstViewedAt: page.firstViewedAt ? page.firstViewedAt.toISOString() : null,
                candleBlownAt: page.candleBlownAt ? page.candleBlownAt.toISOString() : null,
                viewCount: page.viewCount,
                loves: page.loves,
                // When the cleanup cron will really take this free card's
                // photos down (null: never, or no photos). Drives the dock's
                // "Photos come down on …" nudge.
                photoExpiresAt: page.photos.length > 0 ? (photoTakedownAt(page)?.toISOString() || null) : null,
                voiceUrl: page.voiceUrl || null,
                revealAt: page.revealAt ? page.revealAt.toISOString() : null,
                secretGift: page.secretGift || null,
                // The saved opening, cities and birth details, even where the plan does
                // not show them yet: the owner's pickers and upgrade sheet start here.
                edition: clientPage.originalEdition,
                fromPlace: parsePlace(page.fromPlace),
                toPlace: parsePlace(page.toPlace),
                born: toClientBorn(page),
                // The saved annual reminder, so the upgrade sheet's switch
                // reopens ON (and turning it off sends the opt-out).
                reminder: page.reminderEmail && !page.reminderOptOutAt
                    ? { email: page.reminderEmail, phone: page.reminderPhone || null }
                    : null,
            };
        }

        return NextResponse.json({
            success: true,
            page: clientPage,
            // { id, url } plus year, month and caption only where the viewer may see
            // them (VIP and up, or the owner): a free card never leaks captions.
            photos: clientPhotos,
            lockedCount: lockedPhotosCount,
            ...(owner ? { owner } : {}),
        }, {
            headers: {
                'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
                Vary: 'x-edit-token',
            },
        });
    } catch (error) {
        console.error('Fetch card error:', error);
        return NextResponse.json({ success: false, error: 'Failed to fetch card' }, { status: 500 });
    }
}
