import crypto from 'crypto';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sendEmailAlert } from '@/lib/alerts';
import { getClientIp, ipNetworkWhere, sameIpNetwork } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { cleanPhotoEntries, toPhotoRows } from '@/lib/photoMeta';
import { warmOgImage } from '@/lib/og-warm';
import { isValidEmail, sanitizeText } from '@/lib/utils';
import { VALID_THEMES } from '@/lib/entitlements';
import { cleanRevealAt, cleanSecretGift, cleanVoiceUrl } from '@/lib/grants';
import { cleanNewEdition } from '@/lib/editions/catalog';
import { cleanBorn } from '@/lib/birthData';
import { findPlace, loadPlaces } from '@/lib/places';
import { CARD_SOURCE_RE } from '@/lib/sources';
import { CARD_OCCASIONS } from '@/lib/occasions';
import { OCCASION_CARDS_ENABLED } from '@/lib/features';

// Cap per-network creations per hour (IPv4 address, or IPv6 /64). High enough
// for shared networks (family wifi, CGNAT mobile carriers) but low enough to
// stop scripted abuse of storage.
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
 *   - wishes|ages|occasions|tools/<slug>, optionally under hi/ or hinglish/
 *     (CARD_SOURCE_RE in src/lib/sources.js)   internal landing pages
 *   - utm:<source>               campaign attribution
 *   - ref:<tag-or-hostname>      affiliate tag or external referrer
 * Keep the shape strict: this value is grouped in analytics, so free-form
 * query strings or URLs would explode the cardinality and leak PII.
 */
function normalizeSource(value) {
    if (typeof value !== 'string') return null;
    const source = value.trim().toLowerCase().slice(0, 60);
    if (!source) return null;
    if (CARD_SOURCE_RE.test(source)) return source;
    if (/^(utm|ref):[a-z0-9][a-z0-9._-]{0,40}$/.test(source)) return source;
    return null;
}

/**
 * The city catalogue lookup, loaded only when this request names a city (the
 * list is a lazy ~47 KB chunk). If it cannot be loaded the cities are simply
 * dropped: creating a card never fails on an extra.
 */
async function placeLookup(body) {
    const named = (body.edition === 'plane' && (body.fromPlaceId || body.toPlaceId)) || body.born?.placeId;
    if (!named) return undefined;
    try {
        await loadPlaces();
        return findPlace;
    } catch (error) {
        console.error('Places catalogue unavailable:', error?.message || error);
        return undefined;
    }
}

export async function POST(request) {
    try {
        // Malformed JSON is the caller's mistake, not a server fault: a 400,
        // never the critical "creation failed" alert email.
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
        }
        const {
            recipientName, birthdayDate, message, theme, photos, reminderEmail, remindNextYear,
            age, senderName, relationship, music, source, voiceUrl, revealAt, secretGift,
            born, occasion, cardLang,
        } = body;

        // Rate limiting, two layers. The Workers binding stops bursts across
        // every isolate; the DB check below is the hourly cap (findMany with a
        // small take is cheaper than count(): we only need to know whether the
        // limit's worth of rows exists). A null IP (host exposes none, e.g.
        // local dev) skips both rather than putting every visitor in one
        // shared "unknown" bucket.
        const ip = getClientIp(request);

        if (ip) {
            if (!(await rateLimit('RL_CREATE', `create:${ipBucket(ip)}`))) {
                return NextResponse.json(
                    { success: false, error: 'You are creating cards too quickly. Please wait a minute and try again.' },
                    { status: 429 }
                );
            }

            const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
            const ipv6 = ip.includes(':');

            // IPv6 matches by /64 (one subscriber can rotate addresses inside
            // it), which can over-match on prefix, so take a wider slice and
            // confirm each row. IPv4 stays an exact match.
            const recent = await prisma.birthdayPage.findMany({
                where: {
                    ...ipNetworkWhere(ip),
                    createdAt: { gte: oneHourAgo },
                },
                select: { ipAddress: true },
                take: ipv6 ? MAX_PAGES_PER_HOUR * 20 : MAX_PAGES_PER_HOUR,
            });
            const recentCount = ipv6 ? recent.filter((row) => sameIpNetwork(row.ipAddress, ip)).length : recent.length;

            if (recentCount >= MAX_PAGES_PER_HOUR) {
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

        // How the card opens, and (optional, free like voice notes) the birth
        // details for the night sky. Both are shown only on plans that include
        // them (buildClientPage); invalid values are dropped, never fatal.
        const finder = await placeLookup(body);
        const opening = cleanNewEdition(body, { findPlace: finder });
        const bornColumns = born && typeof born === 'object' ? cleanBorn(born, { findPlace: finder }).data : undefined;

        // Occasion cards (behind the flag): a known occasion, and the Hindi
        // greeting. Both are fixed at creation. Birthday stays null.
        const validOccasion = OCCASION_CARDS_ENABLED && typeof occasion === 'string' && occasion !== 'birthday' && CARD_OCCASIONS.includes(occasion)
            ? occasion
            : null;
        const validCardLang = OCCASION_CARDS_ENABLED && cardLang === 'hi' ? 'hi' : null;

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
        // Same rule as PATCH: only photos our upload route stored, never
        // other hosts, schemes or bare storage keys. An entry is a URL or
        // { url, year?, month?, caption? } (the memory lane's dates).
        const photoRows = toPhotoRows(cleanPhotoEntries(photos, { max: 24 }));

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
                ...opening,
                ...bornColumns,
                occasion: validOccasion,
                cardLang: validCardLang,
                photos: { create: photoRows },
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
