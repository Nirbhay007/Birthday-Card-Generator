import crypto from 'crypto';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sendEmailAlert } from '@/lib/alerts';
import { getClientIp } from '@/lib/clientIp';
import { warmOgImage } from '@/lib/og-warm';
import { isValidEmail, sanitizeText } from '@/lib/utils';
import { VALID_THEMES } from '@/lib/entitlements';
import { cleanRevealAt, cleanSecretGift, cleanVoiceUrl } from '@/lib/grants';

// Cap per-IP creations per hour. High enough for shared networks (family wifi,
// CGNAT mobile carriers) but low enough to stop scripted abuse of storage.
const MAX_PAGES_PER_HOUR = 10;

/**
 * Card look. Unknown ids become 'fun' (the default free look) instead of
 * being stored blindly; a missing theme keeps the historical 'elegant'.
 */
function cleanTheme(value) {
    if (value === undefined || value === null || value === '') return 'elegant';
    const theme = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return VALID_THEMES.includes(theme) ? theme : 'fun';
}

/**
 * Allowed card.source values:
 *   - wishes/<slug> | ages/<n>   internal landing pages
 *   - utm:<source>               campaign attribution
 *   - ref:<tag-or-hostname>      affiliate tag or external referrer
 * Keep the shape strict: this value is grouped in analytics, so free-form
 * query strings or URLs would explode the cardinality and leak PII.
 */
function normalizeSource(value) {
    if (typeof value !== 'string') return null;
    const source = value.trim().toLowerCase().slice(0, 60);
    if (!source) return null;
    if (/^(wishes|ages)\/[a-z0-9-]+$/.test(source)) return source;
    if (/^(utm|ref):[a-z0-9][a-z0-9._-]{0,40}$/.test(source)) return source;
    return null;
}

export async function POST(request) {
    try {
        const body = await request.json();
        const {
            recipientName, birthdayDate, message, theme, photos, reminderEmail, remindNextYear,
            age, senderName, relationship, music, source, voiceUrl, revealAt, secretGift,
        } = body;

        // Rate Limiting — findMany with take=limit is cheaper than count() for
        // threshold checks: we only need to know whether >= limit rows exist.
        // A null IP (host exposes none, e.g. local dev) skips the check rather
        // than putting every visitor in one shared "unknown" bucket.
        const ip = getClientIp(request);

        if (ip) {
            const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

            const recentCheck = await prisma.birthdayPage.findMany({
                where: {
                    ipAddress: ip,
                    createdAt: { gte: oneHourAgo },
                },
                select: { id: true },
                take: MAX_PAGES_PER_HOUR,
            });

            if (recentCheck.length >= MAX_PAGES_PER_HOUR) {
                return NextResponse.json(
                    { success: false, error: `Rate limit exceeded. You can create up to ${MAX_PAGES_PER_HOUR} pages per hour.` },
                    { status: 429 }
                );
            }
        }

        // Trim before validating: whitespace-only names are not names, and the
        // stored value should match what the creator sees.
        const cleanRecipientName = sanitizeText(recipientName, 80, { trim: true });
        if (!cleanRecipientName) {
            return NextResponse.json({ success: false, error: 'Recipient name is required' }, { status: 400 });
        }

        const validReminderEmail = remindNextYear === true && typeof reminderEmail === 'string'
            ? sanitizeText(reminderEmail, 255, { trim: true })
            : '';

        const parsedAge = typeof age === 'number' ? Math.trunc(age) : parseInt(age, 10);
        const validAge = Number.isFinite(parsedAge) && parsedAge >= 1 && parsedAge <= 120 ? parsedAge : null;
        const cleanSender = sanitizeText(senderName, 80, { trim: true });
        const validSender = cleanSender.length > 0 ? cleanSender : null;
        const cleanRelationship = sanitizeText(relationship, 30, { trim: true });
        const validRelationship = cleanRelationship.length > 0 ? cleanRelationship : null;
        const MUSIC_CHOICES = ['classic', 'rock', 'musicbox', 'party', 'off', 'beats', 'strings', 'piano', 'waltz', 'lullaby', 'fanfare', 'retro', 'acoustic', 'reggae', 'techno', 'neon', 'sunset', 'starlight', 'chamber', 'marching'];
        const validMusic = MUSIC_CHOICES.includes(music) ? music : 'classic';
        const validSource = normalizeSource(source);

        // Premiere inputs. Saved on any card (the owner can set them up before
        // paying); they are only served to recipients once the plan includes
        // them (buildClientPage). Invalid values are dropped, never fatal.
        const validVoiceUrl = cleanVoiceUrl(voiceUrl);
        const validRevealAt = cleanRevealAt(revealAt);
        const validSecretGift = cleanSecretGift(secretGift);

        let validBirthdayDate = null;
        if (birthdayDate) {
            const parsed = new Date(birthdayDate);
            if (!Number.isNaN(parsed.getTime())) {
                const now = Date.now();
                const minTime = now - 35 * 24 * 60 * 60 * 1000; // allow buffer for timezone differences
                const maxTime = now + 370 * 24 * 60 * 60 * 1000; // allow buffer up to ~1 year ahead
                if (parsed.getTime() >= minTime && parsed.getTime() <= maxTime) {
                    validBirthdayDate = parsed;
                }
            }
        }

        // A reminder without a date or a real address is a promise we cannot
        // keep. Reject it instead of silently dropping the opt-in.
        let reminderEmailToStore = null;
        if (remindNextYear === true) {
            if (!validBirthdayDate) {
                return NextResponse.json(
                    { success: false, error: 'Add the birthday date so we know when to send your reminder.' },
                    { status: 400 }
                );
            }
            if (!isValidEmail(validReminderEmail)) {
                return NextResponse.json(
                    { success: false, error: 'Enter a valid email for your birthday reminder.' },
                    { status: 400 }
                );
            }
            reminderEmailToStore = validReminderEmail;
        }

        // Ownership secret: whoever holds this token may edit the card later
        // (theme/music/message via PATCH). Returned once to the creator and
        // kept in their browser's localStorage — never rendered on the page.
        const editToken = crypto.randomBytes(24).toString('hex'); // 192-bit

        const cleanMessage = typeof message === 'string' ? sanitizeText(message, 2000) : null;
        const cleanPhotos = Array.isArray(photos)
            ? photos
                .map((url) => sanitizeText(url, 2000, { trim: true }))
                // Same rule as PATCH: upload-service URLs only, never other
                // schemes or bare storage keys.
                .filter((url) => /^https?:\/\//i.test(url))
                .slice(0, 24)
            : [];

        // Create the page and photos in a transaction
        const page = await prisma.birthdayPage.create({
            data: {
                editToken,
                recipientName: cleanRecipientName,
                birthdayDate: validBirthdayDate,
                message: cleanMessage,
                theme: cleanTheme(theme),
                ipAddress: ip,
                reminderEmail: reminderEmailToStore,
                age: validAge,
                senderName: validSender,
                relationship: validRelationship,
                music: validMusic,
                source: validSource,
                voiceUrl: validVoiceUrl,
                revealAt: validRevealAt,
                secretGift: validSecretGift,
                photos: {
                    create: cleanPhotos.map((url, index) => ({
                        url,
                        order: index,
                    })),
                },
            },
        });

        warmOgImage(request, page);

        return NextResponse.json({ success: true, id: page.id, editToken });
    } catch (error) {
        console.error('Create page error:', error);
        sendEmailAlert({
            title: 'CRITICAL: Birthday Card Creation Failed',
            message: `Card creation failed in /api/birthday: ${error?.message || 'Database or server error'}.`,
            level: 'critical',
        }).catch(console.error);
        return NextResponse.json({ success: false, error: 'Failed to create page' }, { status: 500 });
    }
}
