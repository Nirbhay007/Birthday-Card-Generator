import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import prisma from '@/lib/prisma';
import { ipBucket, rateLimit } from '@/lib/rateLimit';

/**
 * Product + donation funnel analytics (append-only, no PII — no cookies, no
 * IP stored). POST /api/support/track
 *   { event, path?, amount?, currency?, sessionId?, cardId?, label? }
 *
 *   amount    MINOR units (paise / cents), an integer, only on money events;
 *             send `currency` ('INR' | 'USD') with it. pay_click (a donation)
 *             keeps whole rupees: /api/stats reads it that way.
 *   sessionId random per-tab id from lib/track.js (joins one visitor's steps)
 *   cardId    the card an event is about (cuid-like, 20-40 alphanumerics)
 *   label     short tag, up to 40 chars of [a-z0-9_:-]
 * Every optional field is validated and silently dropped when malformed.
 *
 * Funnel events answer the questions that matter for growth:
 * create_start → create_step_1/2/3 → create_submit → card_created, plus
 * candle_blown (recipient activation) and recipient_create_click (the viral
 * loop from a received card back into the generator).
 *
 * NOTE on UPI: a `upi://pay` link hands off to GPay/PhonePe with no callback,
 * so `pay_click` measures payment *intent*, never completed payments.
 *
 * Fail-open by design: tracking failures (including the SupportEvent table
 * not being migrated yet) never break the donate modal — they just log.
 */

const EVENTS = new Set([
    'modal_open',
    'pay_click',
    'copy_upi',
    'paywall_open',
    'checkout_start',
    'premium_unlock',
    // Conversion instrumentation (client-side intents; payments are verified
    // server-side and never inferred from these events).
    'paywall_cta_click',
    'order_create_failed',
    'upgrade_cta_click',
    'upgrade_click',
    'upgrade_order_failed',
    'upgrade_success',
    'proof_upsell_shown',
    'proof_upsell_click',
    // Photo-cap upsell (free cards show 3 photos; 4+ is the strongest signal).
    'photo_cap_hit',
    'photo_cap_upsell_shown',
    'photo_cap_upsell_click',
    // Checkout recovery + scheduled delivery + group cards.
    'checkout_resume_shown',
    'checkout_resume_click',
    'paywall_resume_shown',
    'paywall_resume_click',
    'paywall_contact_added',
    'paywall_contact_focus',
    'delivery_scheduled',
    'delivery_cancelled',
    'group_card_click',
    'group_card_success',
    'group_wish_cta_click',
    'group_wish_submitted',
    'recipient_remix_shown',
    'recipient_remix_click',
    'reminder_optin',
    'reminder_optout',
    // Acquisition → activation funnel (PII-free; path + event name only).
    'create_start',
    'create_step_1',
    'create_step_2',
    'create_step_3',
    'create_submit',
    'create_failed',
    'create_partial_upload',
    'card_created',
    'candle_blown',
    'recipient_create_click',
    // ── Premium revamp (contracts §18) ──────────────────────────────────
    // Marketing
    'hero_name_submit',
    'hero_cta_click',
    'hero_demo_interact',
    'nav_cta_click',
    'sticky_cta_click',
    'theme_tile_click',
    'theme_tryon_use',
    'pricing_view',
    'pricing_tier_click',
    'showcase_cta_click',
    'wish_copy',
    'wish_use',
    // Create
    'create_preview_open',
    'create_step_3_view',
    'create_vip_theme_pick',
    'create_vip_track_pick',
    'premiere_extras_open',
    'voice_note_recorded',
    'reveal_lock_set',
    'secret_gift_added',
    // Upgrade
    'plan_view',
    'plan_select',
    'vip_compare_view',
    'film_teaser_open',
    'film_teaser_curtain',
    'delivery_teaser_click',
    'checkout_return_wait',
    'premiere_setup_saved',
    // Recipient
    'reveal_gate_view',
    'voice_note_play',
    'film_open',
    'secret_gift_reveal',
    'recipient_reply_click',
    'recipient_footer_click',
    // Premium
    'premium_view',
    'paywall_view',
    'mode_switch',
    'magiclink_copy',
    'magiclink_whatsapp',
    'gift_open',
    // ── v2 measurement: checkout outcomes (upgrade_order_failed stays one
    // more release next to these, so older dashboards keep working) ────────
    'checkout_open',
    'checkout_dismiss',
    'payment_failed',
    'order_failed',
    'grant_stuck',
    // Landing + CTAs
    'page_land',
    'cta_click',
    // Upgrade sheet
    'sheet_open',
    'sheet_close',
    'sheet_letter_click',
    // Owner try-before-you-buy
    'rehearsal_open',
    'rehearsal_cta_click',
    'rehearsal_end',
    'tryon_open',
    'tryon_keep_click',
    'film_teaser_play',
    // Birthday Pass, top-ups and partners
    'pass_view',
    'pass_click',
    'pass_success',
    'topup_view',
    'topup_click',
    'partner_gift_click',
    // Loops, leads and nudges
    'reply_sent',
    'remix_back_click',
    'teams_lead',
    'open_alert_optin',
    'inapp_hint_shown',
    'inapp_open_browser_click',
    'demo_card_open',
    // ── v3 (owner and creator surfaces only: recipients send nothing new) ──
    // Openings. Labels carry an opening id or a role, never a city.
    'create_edition_pick',
    'edition_preview',
    'edition_keep_click',
    'place_pick',
    // Their song. song_take_ready / song_take_failed are written by the server
    // itself and are deliberately not accepted from browsers.
    'song_studio_open',
    'song_lyrics_written',
    'song_lyrics_edited',
    'song_checkout_start',
    'song_take_started',
    'song_take_published',
    'song_downloaded',
    'song_video_made',
    'song_deleted',
    // Memory lane and night sky
    'lane_editor_open',
    'lane_dates_saved',
    'sky_birth_added',
    'sky_teaser_view',
    // Reaction replay and live party (owner side)
    'reaction_setting_on',
    'reaction_setting_off',
    'reaction_watch',
    'reaction_download',
    'reaction_delete',
    'party_link_copy',
    'party_host_join',
    'party_host_end',
    // Occasions, tools and languages (never names, dates or ages)
    'occasion_switch_open',
    'occasion_pick',
    'tool_result',
    'tool_share',
    'lang_switch',
]);

// Money events: `amount` is MINOR units (paise / cents). Everything else
// stores null so amount breakdowns stay clean.
const MINOR_AMOUNT_EVENTS = new Set([
    'checkout_start',
    'upgrade_click',
    'plan_select',
    'checkout_open',
    'checkout_dismiss',
    'payment_failed',
    'order_failed',
    'grant_stuck',
    'upgrade_order_failed',
    'upgrade_success',
    'pass_click',
    'pass_success',
    'topup_click',
    'partner_gift_click',
    'song_checkout_start',
]);
// Donations: whole rupees, as they always were.
const RUPEE_AMOUNT_EVENTS = new Set(['pay_click']);
const MAX_MINOR = 10_000_000; // 1 lakh rupees / $100,000
const MAX_RUPEES = 100_000;

const CURRENCIES = new Set(['INR', 'USD']);
const SESSION_ID_RE = /^[a-z0-9_-]{8,40}$/i;
const CARD_ID_RE = /^[a-z0-9]{20,40}$/i;
const LABEL_RE = /^[a-z0-9_:-]{1,40}$/;

function cleanAmount(event, value) {
    const n = typeof value === 'number' ? value : parseInt(value, 10);
    if (!Number.isFinite(n)) return null;
    if (MINOR_AMOUNT_EVENTS.has(event)) return n >= 1 && n <= MAX_MINOR ? Math.trunc(n) : null;
    if (RUPEE_AMOUNT_EVENTS.has(event)) return n >= 1 && n <= MAX_RUPEES ? Math.trunc(n) : null;
    return null;
}

export async function POST(request) {
    try {
        const body = await request.json().catch(() => ({}));
        const { event, amount, path, currency, sessionId, cardId, label } = body || {};

        if (!EVENTS.has(event)) {
            return NextResponse.json({ success: false, error: 'Unknown event' }, { status: 400 });
        }

        // Per-visitor limit (Workers Rate Limiting binding; per-process Map in
        // local dev). No client IP (local dev only) means no limit.
        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_PUBLIC', `track:${ipBucket(ip)}`))) {
            return NextResponse.json({ success: false, error: 'Slow down' }, { status: 429 });
        }

        const validAmount = cleanAmount(event, amount);
        const cleanPath = typeof path === 'string' && path.startsWith('/')
            ? path.slice(0, 200)
            : null;
        const cleanCurrency = typeof currency === 'string' && CURRENCIES.has(currency.toUpperCase())
            ? currency.toUpperCase()
            : null;
        const cleanSessionId = typeof sessionId === 'string' && SESSION_ID_RE.test(sessionId) ? sessionId : null;
        const cleanCardId = typeof cardId === 'string' && CARD_ID_RE.test(cardId) ? cardId : null;
        const cleanLabel = typeof label === 'string' && LABEL_RE.test(label.toLowerCase()) ? label.toLowerCase() : null;

        await prisma.supportEvent.create({
            data: {
                event,
                // Amount is only meaningful on money events; ignore it otherwise
                // so amount breakdowns stay clean. A currency only travels with
                // an amount.
                amount: validAmount,
                currency: validAmount !== null ? cleanCurrency : null,
                path: cleanPath,
                sessionId: cleanSessionId,
                cardId: cleanCardId,
                label: cleanLabel,
            },
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        // Fail-open: never break the donate/funnel flow on tracking errors
        // (e.g. SupportEvent table not migrated yet or transient DB proxy drop).
        console.warn('Support track skipped:', error?.message || error);
        return NextResponse.json({ success: false }, { status: 200 });
    }
}
