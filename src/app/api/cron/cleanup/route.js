import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { deleteFilesFromR2, listR2Files, getR2KeyFromUrl } from '@/lib/r2';
import { voiceKeyFromUrl } from '@/lib/grants';

/**
 * GET /api/cron/cleanup — daily storage purge for FREE cards (04:00 UTC).
 *
 * 1. Expired free cards (no reminder, created > 7 days ago, birthday > 7 days
 *    ago or unset): their photos are deleted from R2 and the DB, and a saved
 *    voice note is deleted and voiceUrl cleared. The card row stays.
 * 2. Orphan sweep: photos/ and voice/ uploads older than 7 days that no Photo
 *    row (photos/) or BirthdayPage.voiceUrl (voice/) uses. Seven days, not
 *    one: a Love Letter studio draft made before universe/ existed keeps its
 *    photos under photos/ with no order yet, and a giver often comes back
 *    days later to pay.
 *    music/ and universe/ are never swept: Love Letter Universe media (custom
 *    songs, cover and album photos) is never linked to a Photo row, so the
 *    old sweep deleted things people paid for. Universe photos uploaded
 *    before they had their own prefix sit under photos/; any photos/ key that
 *    a PremiumOrder.snapshotUrl references (`photo`, `photoUrl`, `pics`) is
 *    kept too.
 *
 * Paid cards (isVip, isVipPro, isGroup, or any plan) are never touched, and
 * an object another card still references is never deleted. A photo URL can
 * only ever delete a photos/ key, a voice URL only a voice/ key.
 * Protected by CRON_SECRET; refuses to run in production without one.
 */

// Cloudflare Workers have a 30s CPU time limit on the paid plan.

const DAY_MS = 24 * 60 * 60 * 1000;

const FREE_CARD = {
    isVip: false,
    isVipPro: false,
    isGroup: false,
    plan: null,
};

function uploadedBefore(file, cutoff) {
    const uploadedAt = file.lastModified ? new Date(file.lastModified) : new Date(0);
    return uploadedAt < cutoff;
}

// Card photos are stored as free-form URLs, so a card can point at any key.
// Only keys our upload route mints under photos/ may ever be deleted from a
// photo URL (never music/, voice/, og/ or anything else).
const PHOTO_KEY = /^photos\/[A-Za-z0-9._-]+$/;

function photoKeyFromUrl(url) {
    if (typeof url !== 'string' || !url || url.includes('vercel-storage.com')) return null; // legacy, migrated
    let key = getR2KeyFromUrl(url);
    if (typeof key !== 'string') return null;
    key = key.split(/[?#]/)[0];
    try {
        key = decodeURIComponent(key);
    } catch {
        return null;
    }
    return PHOTO_KEY.test(key) ? key : null;
}

/**
 * photos/ keys referenced by Love Letter Universe snapshots (the `photo` /
 * `photoUrl` cover and the `pics` album of every order's /premium link). Any
 * order status: an unpaid checkout can still be resumed from its recovery
 * email, and a paid one is forever.
 */
async function universePhotoKeys() {
    const keys = new Set();
    const rows = await prisma.premiumOrder.findMany({
        where: { snapshotUrl: { not: null } },
        select: { snapshotUrl: true },
    });
    for (const row of rows) {
        let params;
        try {
            params = new URL(row.snapshotUrl, 'https://birthdaygen.local').searchParams;
        } catch {
            continue;
        }
        const urls = [params.get('photo'), params.get('photoUrl')];
        try {
            const pics = JSON.parse(params.get('pics') || '[]');
            if (Array.isArray(pics)) urls.push(...pics);
        } catch { }
        for (const url of urls) {
            const key = photoKeyFromUrl(url);
            if (key) keys.add(key);
        }
    }
    return keys;
}

/**
 * Keys still referenced by a card OTHER than the expiring ones. A free card
 * can copy another card's public photo or voice URL; expiring it must never
 * delete media a different (possibly paid) card still shows.
 */
async function keysStillUsed({ photoKeys, voiceKeys, expiringIds }) {
    const used = new Set();
    const notExpiring = { notIn: expiringIds };
    for (let i = 0; i < photoKeys.length; i += 100) {
        const chunk = photoKeys.slice(i, i + 100);
        const rows = await prisma.photo.findMany({
            where: { pageId: notExpiring, OR: chunk.map((key) => ({ url: { contains: key } })) },
            select: { url: true },
        });
        for (const row of rows) {
            const key = photoKeyFromUrl(row.url);
            if (key) used.add(key);
        }
    }
    for (let i = 0; i < voiceKeys.length; i += 100) {
        const chunk = voiceKeys.slice(i, i + 100);
        const rows = await prisma.birthdayPage.findMany({
            where: { id: notExpiring, OR: chunk.map((key) => ({ voiceUrl: { contains: key } })) },
            select: { voiceUrl: true },
        });
        for (const row of rows) {
            const key = voiceKeyFromUrl(row.voiceUrl);
            if (key) used.add(key);
        }
    }
    return used;
}

export async function GET(request) {
    const secret = (process.env.CRON_SECRET || '').trim();
    const authHeader = request.headers.get('authorization') || '';

    if (!secret && process.env.NODE_ENV === 'production') {
        console.error('[Cleanup] CRON_SECRET is not set; refusing to run in production.');
        return NextResponse.json({ success: false, error: 'CRON_SECRET is not configured.' }, { status: 503 });
    }
    if (secret && authHeader !== `Bearer ${secret}`) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const now = Date.now();
        const sevenDaysAgo = new Date(now - 7 * DAY_MS);

        // 1. Expired free cards that still hold media. Belated cards created
        // recently are protected for at least 7 days from creation. The
        // BirthdayPage rows stay for marketing/retargeting data.
        const expiredPages = await prisma.birthdayPage.findMany({
            where: {
                reminderEmail: null,
                ...FREE_CARD,
                createdAt: { lt: sevenDaysAgo },
                AND: [
                    { OR: [{ birthdayDate: { lt: sevenDaysAgo } }, { birthdayDate: null }] },
                    { OR: [{ photos: { some: {} } }, { voiceUrl: { not: null } }] },
                ],
            },
            select: {
                id: true,
                voiceUrl: true,
                photos: { select: { url: true } },
            },
        });

        const photoPages = expiredPages.filter((p) => p.photos.length > 0);
        const voicePages = expiredPages.filter((p) => p.voiceUrl);
        const expiredPhotoUrls = photoPages.flatMap((p) => p.photos.map((ph) => ph.url));

        // Early exit — nothing expired today, skip expensive R2 scan
        if (expiredPages.length === 0) {
            const keptReminderPages = await prisma.birthdayPage.count({
                where: { reminderEmail: { not: null }, photos: { some: {} } },
            });
            return NextResponse.json({
                success: true,
                deletedExpiredPhotoPages: 0,
                deletedExpiredBlobs: 0,
                deletedExpiredVoiceNotes: 0,
                deletedOrphanedBlobs: 0,
                keptReminderPagesWithPhotos: keptReminderPages,
            });
        }

        const expiredPhotoKeys = [...new Set(expiredPhotoUrls.map(photoKeyFromUrl).filter(Boolean))];
        const expiredVoiceKeys = [...new Set(voicePages.map((p) => voiceKeyFromUrl(p.voiceUrl)).filter(Boolean))];
        const stillUsed = await keysStillUsed({
            photoKeys: expiredPhotoKeys,
            voiceKeys: expiredVoiceKeys,
            expiringIds: expiredPages.map((p) => p.id),
        });

        let deletedExpiredBlobs = 0;
        if (expiredPhotoUrls.length > 0) {
            const r2Keys = expiredPhotoKeys.filter((key) => !stillUsed.has(key));

            if (r2Keys.length > 0) {
                try {
                    await deleteFilesFromR2(r2Keys);
                } catch (r2Err) {
                    console.error('R2 expired photo cleanup error:', r2Err?.message || r2Err);
                }
            }

            deletedExpiredBlobs = expiredPhotoUrls.length;

            // Delete Photo records from DB (page details remain for retargeting)
            await prisma.photo.deleteMany({
                where: { pageId: { in: photoPages.map((p) => p.id) } },
            });
        }

        // Expired free voice notes: delete the object (only ever under voice/)
        // and clear the field, so the card no longer points at it.
        let deletedExpiredVoiceNotes = 0;
        if (voicePages.length > 0) {
            const voiceKeys = expiredVoiceKeys.filter((key) => !stillUsed.has(key));
            if (voiceKeys.length > 0) {
                try {
                    await deleteFilesFromR2(voiceKeys);
                } catch (r2Err) {
                    console.error('R2 expired voice cleanup error:', r2Err?.message || r2Err);
                }
            }
            const cleared = await prisma.birthdayPage.updateMany({
                where: { id: { in: voicePages.map((p) => p.id) }, ...FREE_CARD },
                data: { voiceUrl: null },
            });
            deletedExpiredVoiceNotes = cleared.count;
        }

        // 2. Orphaned/unlinked uploads, listed per prefix so a large photos/
        // folder can never hide voice/ from the sweep.
        let deletedOrphanedBlobs = 0;
        try {
            const [photoFiles, voiceFiles] = await Promise.all([
                listR2Files({ prefix: 'photos/', limit: 1000 }),
                listR2Files({ prefix: 'voice/', limit: 1000 }),
            ]);
            const orphanedKeys = [];

            if (photoFiles?.length) {
                const [allActivePhotos, universeKeys] = await Promise.all([
                    prisma.photo.findMany({ select: { url: true } }),
                    universePhotoKeys(),
                ]);
                const activeUrls = new Set(allActivePhotos.map((p) => p.url));
                const activeKeys = new Set(allActivePhotos.map((p) => getR2KeyFromUrl(p.url)).filter(Boolean));
                for (const key of universeKeys) activeKeys.add(key);
                for (const f of photoFiles) {
                    if (!f.key?.startsWith('photos/')) continue;
                    if (!uploadedBefore(f, sevenDaysAgo)) continue;
                    if (activeUrls.has(f.url) || activeKeys.has(f.key)) continue;
                    orphanedKeys.push(f.key);
                }
            }

            if (voiceFiles?.length) {
                const voicePagesInUse = await prisma.birthdayPage.findMany({
                    where: { voiceUrl: { not: null } },
                    select: { voiceUrl: true },
                });
                const voiceKeysInUse = new Set(voicePagesInUse.map((p) => voiceKeyFromUrl(p.voiceUrl)).filter(Boolean));
                for (const f of voiceFiles) {
                    if (!f.key?.startsWith('voice/')) continue;
                    if (!uploadedBefore(f, sevenDaysAgo)) continue;
                    if (voiceKeysInUse.has(f.key)) continue;
                    orphanedKeys.push(f.key);
                }
            }

            if (orphanedKeys.length > 0) {
                deletedOrphanedBlobs = await deleteFilesFromR2(orphanedKeys);
            }
        } catch (listErr) {
            console.warn('Orphaned R2 list/cleanup skipped:', listErr?.message || listErr);
        }

        // Count pages with reminder email whose photos were preserved
        const keptReminderPages = await prisma.birthdayPage.count({
            where: {
                reminderEmail: { not: null },
                photos: { some: {} },
            },
        });

        return NextResponse.json({
            success: true,
            deletedExpiredPhotoPages: photoPages.length,
            deletedExpiredBlobs,
            deletedExpiredVoiceNotes,
            deletedOrphanedBlobs,
            keptReminderPagesWithPhotos: keptReminderPages,
        });
    } catch (error) {
        console.error('Cleanup error:', error);
        return NextResponse.json({ success: false, error: 'Cleanup failed' }, { status: 500 });
    }
}
