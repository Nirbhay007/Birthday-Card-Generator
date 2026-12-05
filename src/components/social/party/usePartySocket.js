'use client';

import { useEffect, useRef, useState } from 'react';
import { createPartyClient } from './partyClient';
import { createSimulatedParty } from './simulatedParty';
import { readSid, saveSid } from './partyUtils';

// A phone that has been in the background this long gives its seat up quietly and rejoins on return.
const HIDDEN_CLOSE_MS = 60_000;
const OWNER_TOKEN_KEY = (cardId) => `bgen_edit_token_${cardId}`;

function readOwnerToken(cardId) {
    try {
        return window.localStorage.getItem(OWNER_TOKEN_KEY(cardId)) || '';
    } catch {
        return '';
    }
}

/**
 * POST /api/party/{id}/join → what partyClient's getJoin() expects.
 * The card's creator (edit token) joins as host; everyone else as a guest.
 */
async function requestJoin(cardId, { host = false, star = false, nickname = '' }) {
    const role = host ? 'h' : 'g';
    const sid = readSid(cardId, role);
    const headers = { 'Content-Type': 'application/json' };
    if (host) {
        const token = readOwnerToken(cardId);
        if (token) headers['x-edit-token'] = token;
    }
    let response;
    try {
        response = await fetch(`/api/party/${encodeURIComponent(cardId)}/join`, {
            method: 'POST',
            cache: 'no-store',
            headers,
            body: JSON.stringify({ ...(nickname ? { nickname } : null), ...(sid ? { sid } : null), ...(star ? { star: true } : null) }),
        });
    } catch {
        return { ok: false, code: 'network' };
    }
    let data = {};
    try {
        data = await response.json();
    } catch {
        // a gateway page: handled by the status below
    }
    if (response.ok && data.success && typeof data.token === 'string') {
        saveSid(cardId, role, data.sid);
        return { ok: true, ...data };
    }
    if (response.status === 429) return { ok: false, code: 'rate_limited' };
    if (response.status === 404) return { ok: false, code: 'not_found' };
    if (response.status === 403 && (data.code === 'closed' || data.code === 'off')) {
        return { ok: false, code: data.code, opensAt: data.opensAt || null, closesAt: data.closesAt || null };
    }
    if (response.status === 400 && data.code === 'nickname') return { ok: false, code: 'nickname', reason: data.reason || 'blocked' };
    return { ok: false, code: 'server_error' };
}

/** The pretend room (rehearsal, demo) behind the same interface as partyClient. */
function simulatedClient({ name, pointers, onMessage, onState }) {
    let state = 'idle';
    const set = (next, detail = {}) => {
        state = next;
        onState(next, detail);
    };
    const sim = createSimulatedParty({
        name,
        pointers,
        onMessage: (msg) => {
            if (msg.t === 'hi') set('live', { info: { sid: 'simulated', role: 'g', star: true, color: 5, nickname: name, closesAt: null } });
            onMessage(msg);
        },
    });
    return {
        connect() {
            set('joining');
            sim.start();
            return Promise.resolve();
        },
        send: (msg) => sim.send(msg),
        leave() {
            sim.close();
            set('left');
        },
        pause() {},
        resume: () => Promise.resolve(),
        close() {
            sim.close();
        },
        serverNow: sim.serverNow,
        getState: () => state,
    };
}

/**
 * usePartySocket({ cardId, simulated, simName, pointers, onMessage })
 *
 * One person's seat in a card's live party. `join(intent)` starts it:
 *   intent { host?, star?, nickname? }: the creator joins with { host: true },
 *   the recipient with { star: true } (the crown seat), a guest with { nickname }.
 * `status` follows partyClient (idle joining live reconnecting lost unavailable
 * closed off nickname ended removed replaced full policy left away); `detail`
 * has { info: { sid, role, star, color, nickname, closesAt }, reason, opensAt,
 * closesAt }. Every frame from the room goes to `onMessage`. `simulated` runs
 * the pretend room instead (no network).
 * Returns { status, detail, join, rejoin, leave, send, serverNow }.
 */
export default function usePartySocket({ cardId, simulated = false, simName = 'You', pointers = true, onMessage }) {
    const [status, setStatus] = useState('idle');
    const [detail, setDetail] = useState({});
    const clientRef = useRef(null);
    const intentRef = useRef(null);
    const messageRef = useRef(onMessage);
    const hiddenTimerRef = useRef(0);

    useEffect(() => {
        messageRef.current = onMessage;
    });

    const start = (intent) => {
        clientRef.current?.close();
        intentRef.current = intent;
        const onState = (next, extra) => {
            setStatus(next);
            setDetail(extra || {});
        };
        const forward = (msg) => messageRef.current?.(msg);
        const client = simulated
            ? simulatedClient({ name: simName, pointers, onMessage: forward, onState })
            : createPartyClient({ getJoin: () => requestJoin(cardId, intent), onMessage: forward, onState });
        clientRef.current = client;
        return client.connect();
    };

    // Hidden for a minute: give the seat up; back on screen: take it again.
    useEffect(() => {
        if (simulated) return undefined;
        const onVisibility = () => {
            window.clearTimeout(hiddenTimerRef.current);
            if (document.visibilityState === 'hidden') {
                hiddenTimerRef.current = window.setTimeout(() => clientRef.current?.pause(), HIDDEN_CLOSE_MS);
            } else {
                clientRef.current?.resume();
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.clearTimeout(hiddenTimerRef.current);
        };
    }, [simulated]);

    // Whichever client is current at unmount is the one to close.
    useEffect(() => () => clientRef.current?.close(), []);

    return {
        status,
        detail,
        join: start,
        /** After `lost`, `unavailable`, `policy`, `full` or a Leave: the same intent again. */
        rejoin: () => (intentRef.current ? start(intentRef.current) : undefined),
        leave: () => clientRef.current?.leave(),
        send: (msg) => !!clientRef.current?.send(msg),
        serverNow: () => (clientRef.current ? clientRef.current.serverNow() : Date.now()),
    };
}
