import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import prisma from '@/lib/prisma';

/**
 * Product + donation funnel analytics (append-only, no PII — no cookies, no
 * IP stored). POST /api/support/track { event, amount?, path? }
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
]);

// Events whose `amount` is stored (major currency units, truncated to an
// integer). Everything else stores null so amount breakdowns stay clean.
const AMOUNT_EVENTS = new Set(['pay_click', 'checkout_start', 'upgrade_click', 'plan_select']);

// Best-effort per-IP throttle, mirroring the birthday react route.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const hits = new Map();

function throttled(ip) {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    arr.push(now);
    hits.set(ip, arr);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return arr.length > MAX_PER_WINDOW;
}

export async function POST(request) {
    try {
        const body = await request.json().catch(() => ({}));
        const { event, amount, path } = body || {};

        if (!EVENTS.has(event)) {
            return NextResponse.json({ success: false, error: 'Unknown event' }, { status: 400 });
        }

        const ip = getClientIp(request);
        if (ip && throttled(ip)) {
            return NextResponse.json({ success: false, error: 'Slow down' }, { status: 429 });
        }

        const n = typeof amount === 'number' ? amount : parseInt(amount, 10);
        const validAmount = Number.isFinite(n) && n >= 1 && n <= 100000 ? Math.trunc(n) : null;
        const cleanPath = typeof path === 'string' && path.startsWith('/')
            ? path.slice(0, 200)
            : null;

        await prisma.supportEvent.create({
            data: {
                event,
                // Amount is only meaningful on money events; ignore it otherwise
                // so amount breakdowns stay clean.
                amount: AMOUNT_EVENTS.has(event) ? validAmount : null,
                path: cleanPath,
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
