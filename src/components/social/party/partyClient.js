/**
 * The browser end of the live party socket (protocol: party/protocol.js).
 * Plain JavaScript with every browser object passed in, so reconnects, clock
 * sync and close codes are testable in Node with a stand-in WebSocket.
 *
 * Lifecycle of one client:
 *   connect()  asks `getJoin()` for a token (POST /api/party/{id}/join), opens
 *              the socket with the token in the subprotocol list, and goes
 *              `live` on the room's first frame (`hi`).
 *   dropped    1/2/4/8/15 s ±30% retries for 2 minutes, then `lost` ("Rejoin").
 *              A party that never reached `live` gives up after 3 tries:
 *              `unavailable` ("Live party isn't available on this connection").
 *              No polling: a laggy imitation of a live room costs more than it gives.
 *   closes     4000 ended, 4001 replaced (another tab took this seat), 4003
 *              removed, 4008 policy, 4009 full: all final until the person
 *              chooses to rejoin.
 *   pause()    the page was hidden for a minute: close quietly; resume() rejoins.
 *
 * States: idle joining live reconnecting lost unavailable closed off nickname
 *         ended removed replaced full policy left away
 * onState(state, detail): detail may hold { info, reason, opensAt, closesAt }.
 * onMessage(msg): every parsed frame from the room, `hi` included.
 */

import { CLOSE, PARTY_PROTOCOL, encodeFrame, parseServerFrame } from '../../../../party/protocol.js';
import { backoffDelay, clockFromPings } from './partyUtils.js';

const OPEN = 1;
const HEARTBEAT_MS = 25_000;
const HI_TIMEOUT_MS = 8_000;
const GIVE_UP_AFTER_MS = 120_000;
const MAX_FIRST_FAILURES = 3;
const BUFFER_LIMIT = 16 * 1024;
const PING_GAPS_MS = [0, 600, 1200];

const FINAL_CLOSES = {
    [CLOSE.ENDED]: 'ended',
    [CLOSE.REPLACED]: 'replaced',
    [CLOSE.REMOVED]: 'removed',
    [CLOSE.POLICY]: 'policy',
    [CLOSE.FULL]: 'full',
};

export function createPartyClient({
    getJoin,
    onMessage = () => {},
    onState = () => {},
    WebSocketImpl = globalThis.WebSocket,
    now = Date.now,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
    random = Math.random,
} = {}) {
    let state = 'idle';
    let info = null;
    let ws = null;
    let gen = 0; // bumped by every attempt and teardown: late callbacks of an old one do nothing
    let everLive = false;
    let failures = 0;
    let droppedAt = 0;
    let offset = 0;
    let samples = [];
    const timers = { retry: 0, heartbeat: 0, hi: 0, pings: [] };

    const setState = (next, detail = {}) => {
        state = next;
        onState(next, { info, ...detail });
    };

    const clearAll = () => {
        clearTimer(timers.retry);
        clearTimer(timers.heartbeat);
        clearTimer(timers.hi);
        timers.pings.forEach(clearTimer);
        timers.pings = [];
        timers.retry = 0;
        timers.heartbeat = 0;
        timers.hi = 0;
    };

    const dropSocket = () => {
        const old = ws;
        ws = null;
        if (!old) return;
        old.onopen = null;
        old.onmessage = null;
        old.onerror = null;
        old.onclose = null;
        try {
            old.close(1000, 'bye');
        } catch {
            // already closing
        }
    };

    const send = (msg) => {
        if (state !== 'live' || !ws || ws.readyState !== OPEN) return false;
        // A pointer is worth nothing late: skip it while the socket is backed up.
        if (msg.t === 'c' && ws.bufferedAmount > BUFFER_LIMIT) return false;
        try {
            ws.send(encodeFrame(msg));
            return true;
        } catch {
            return false;
        }
    };

    const beat = (mine) => {
        timers.heartbeat = setTimer(() => {
            if (mine !== gen || !ws || ws.readyState !== OPEN) return;
            try {
                ws.send('ping');
            } catch {
                // the close handler takes it from here
            }
            beat(mine);
        }, HEARTBEAT_MS);
    };

    // Three pings; the one with the shortest round trip sets the offset.
    const syncClock = (mine, helloNow) => {
        samples = [];
        offset = Number.isFinite(helloNow) ? helloNow - now() : 0;
        PING_GAPS_MS.forEach((gap) => {
            timers.pings.push(setTimer(() => {
                if (mine === gen) send({ t: 'p', c: now() });
            }, gap));
        });
    };

    const retryLater = (mine) => {
        if (mine !== gen) return;
        dropSocket();
        clearAll();
        if (!everLive) {
            failures += 1;
            if (failures >= MAX_FIRST_FAILURES) {
                setState('unavailable');
                return;
            }
            setState('joining');
            timers.retry = setTimer(() => attempt(), backoffDelay(failures - 1, random));
            return;
        }
        if (!droppedAt) droppedAt = now();
        if (now() - droppedAt > GIVE_UP_AFTER_MS) {
            setState('lost');
            return;
        }
        setState('reconnecting');
        timers.retry = setTimer(() => attempt(), backoffDelay(failures++, random));
    };

    async function attempt() {
        gen += 1;
        const mine = gen;
        clearAll();
        dropSocket();
        if (state !== 'reconnecting') setState(everLive ? 'reconnecting' : 'joining');

        let join;
        try {
            join = await getJoin();
        } catch {
            join = { ok: false, code: 'network' };
        }
        if (mine !== gen) return;

        if (!join?.ok) {
            const code = join?.code;
            if (code === 'closed') return setState('closed', { opensAt: join.opensAt || null, closesAt: join.closesAt || null });
            if (code === 'off' || code === 'not_found') return setState('off');
            if (code === 'nickname') return setState('nickname', { reason: join.reason || 'blocked' });
            return retryLater(mine);
        }

        info = {
            sid: join.sid,
            role: join.role,
            star: !!join.star,
            color: join.color,
            nickname: join.nickname,
            closesAt: join.closesAt || null,
        };

        let socket;
        try {
            socket = new WebSocketImpl(join.wsUrl, [PARTY_PROTOCOL, `tk.${join.token}`]);
        } catch {
            return retryLater(mine);
        }
        ws = socket;
        timers.hi = setTimer(() => retryLater(mine), HI_TIMEOUT_MS);

        socket.onmessage = (event) => {
            if (mine !== gen) return;
            const msg = parseServerFrame(typeof event.data === 'string' ? event.data : '');
            if (!msg) return;
            if (msg.t === 'hi') {
                clearTimer(timers.hi);
                timers.hi = 0;
                everLive = true;
                failures = 0;
                droppedAt = 0;
                info = { ...info, star: !!msg.me?.s };
                setState('live');
                beat(mine);
                syncClock(mine, msg.now);
            } else if (msg.t === 'P') {
                samples.push({ sent: msg.c, received: now(), server: msg.s });
                const best = clockFromPings(samples);
                if (best) offset = best.offset;
            }
            onMessage(msg);
        };
        socket.onclose = (event) => {
            if (mine !== gen) return;
            const final = FINAL_CLOSES[event?.code];
            if (final) {
                gen += 1;
                clearAll();
                ws = null;
                setState(final);
                return;
            }
            retryLater(mine);
        };
        socket.onerror = () => {
            // A close always follows; it decides what happens next.
        };
    }

    return {
        /** Join and connect. Safe to call again after `lost`, `unavailable`, `policy` or `full`. */
        connect() {
            failures = 0;
            droppedAt = 0;
            return attempt();
        },
        send,
        /** Leave on purpose: no retries. */
        leave() {
            gen += 1;
            clearAll();
            dropSocket();
            setState('left');
        },
        /** The page has been hidden a while: close quietly, keep the seat's identity for resume(). */
        pause() {
            if (state !== 'live' && state !== 'reconnecting' && state !== 'joining') return;
            gen += 1;
            clearAll();
            dropSocket();
            setState('away');
        },
        resume() {
            if (state !== 'away') return Promise.resolve();
            failures = 0;
            droppedAt = 0;
            return attempt();
        },
        /** Tear down without telling anyone (unmount). */
        close() {
            gen += 1;
            clearAll();
            dropSocket();
            state = 'idle';
        },
        serverNow: () => now() + offset,
        getState: () => state,
    };
}
