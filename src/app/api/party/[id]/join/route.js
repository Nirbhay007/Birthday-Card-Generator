import { getEntitlements } from '@/lib/entitlements';
import { PARTY_LIVE } from '@/lib/features';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket } from '@/lib/rateLimit';
import { mediaTokenSecret, signToken } from '@/lib/signedToken';
import { cleanNickname } from '@/lib/party/nickname';
import { isPartyOpen, partyWindow } from '@/lib/party/window';
import { colorFor, ipTag, newSid, partyWsUrl } from '@/lib/party/roomClient';
import { PARTY_TOKEN_SCOPE, isValidSid } from '../../../../../../party/protocol.js';
import { CARD_ID_RE, limited, loadCard, notFound, ownerState, refuse, respond, tooMany } from '@/lib/socialApi';

/**
 * POST /api/party/[id]/join: a ticket to the card's live party room.
 *
 * Body (all optional): { nickname, sid, star }.
 *   nickname  2-20 characters, run through the blocklist (src/lib/party/nickname.js).
 *             Required for a guest; the host and the recipient get their own
 *             name when they send none.
 *   sid       this device's stable id (8-40 of A-Za-z0-9_-); minted when absent.
 *             Never shown to anyone: it only lets a reconnect replace its own
 *             old socket and lets the host's Remove stick.
 *   star      the recipient on the normal card link asks for the crown seat;
 *             the room gives it to the first to ask. Never for the host.
 * The card's creator (valid x-edit-token) joins as host; everyone else is a guest.
 *
 * → { token, wsUrl, sid, role: 'h'|'g', star, color, nickname, closesAt }
 *   The token is valid 120 s and goes in the WebSocket subprotocols
 *   ['bgen-party.v1', 'tk.' + token], never in the URL. worker.js verifies it
 *   and tells the room who is connecting.
 * 403 off (not a Group card, or switched off) | closed (+ opensAt, closesAt);
 * 400 nickname (+ reason: length | chars | blocked).
 */

const TOKEN_TTL_SEC = 120;

/** A creator-typed name that is also fit to show everyone, else the fallback. */
function usableName(raw, fallback) {
    const clean = cleanNickname(String(raw || ''));
    return clean.ok ? clean.nickname : fallback;
}

export async function POST(request, { params }) {
    try {
        const { id } = await params;
        if (!CARD_ID_RE.test(id || '') || !PARTY_LIVE) return notFound();
        if (await limited(request, 'RL_WRITE', 'party-join')) return tooMany();

        const secret = mediaTokenSecret();
        if (!secret) return refuse(503, 'unavailable', 'The live party is not available right now.');

        const body = await request.json().catch(() => ({}));
        const input = body && typeof body === 'object' ? body : {};

        const page = await loadCard(id);
        if (!page) return notFound();
        if (!getEntitlements(page).party || page.partyOff === true) {
            return refuse(403, 'off', 'This card has no live party.');
        }
        const window = partyWindow(page);
        if (!isPartyOpen(window)) {
            const upcoming = window.opensAt && new Date(window.opensAt).getTime() > Date.now();
            return refuse(403, 'closed', 'The live party is not open right now.', {
                opensAt: upcoming ? window.opensAt : null,
                closesAt: window.closesAt,
            });
        }

        const host = ownerState(request, page) === 'owner';
        const star = !host && input.star === true;
        let nickname;
        if (typeof input.nickname === 'string' && input.nickname.trim()) {
            const clean = cleanNickname(input.nickname);
            if (!clean.ok) return refuse(400, 'nickname', 'Please pick a different name.', { reason: clean.reason });
            nickname = clean.nickname;
        } else if (host) {
            nickname = usableName(page.senderName, 'Host');
        } else if (star) {
            nickname = usableName(page.recipientName, 'Guest of honour');
        } else {
            return refuse(400, 'nickname', 'Please add a name so everyone knows who you are.', { reason: 'length' });
        }

        const sid = isValidSid(input.sid) ? input.sid : newSid();
        const color = colorFor(sid);
        const role = host ? 'h' : 'g';
        const closesAtMs = window.closesAt ? new Date(window.closesAt).getTime() : 0;
        const token = await signToken(secret, PARTY_TOKEN_SCOPE, {
            c: id,
            s: sid,
            n: nickname,
            r: role,
            st: star ? 1 : 0,
            k: color,
            ip: await ipTag(secret, ipBucket(getClientIp(request) || 'unknown')),
            cl: closesAtMs > 0 ? Math.floor(closesAtMs / 1000) : 0,
            e: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC,
        });

        return respond({
            success: true,
            token,
            wsUrl: partyWsUrl(request, id),
            sid,
            role,
            star,
            color,
            nickname,
            closesAt: window.closesAt,
        }, 200, { Vary: 'x-edit-token' });
    } catch (error) {
        console.error('Party join error:', error);
        return refuse(500, 'server_error', 'Could not join the party.');
    }
}
