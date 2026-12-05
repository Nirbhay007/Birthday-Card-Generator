import { DurableObject } from "cloudflare:workers";
import { readPartyClaims } from "./upgrade.js";
import {
    CLOSE,
    LIMITS,
    PARTY_PROTOCOL,
    encodeFrame,
    isValidSid,
    parseClientFrame,
    participantView,
} from "./protocol.js";
import { PARTY_ANYTIME_SESSION_MS, PARTY_EMPTY_CLOSE_MS } from "../src/lib/party/window.js";

/**
 * One live party room per card (`env.PARTY_ROOM.idFromName(cardId)`).
 *
 * Sockets use the Hibernation API: the object sleeps between messages and its
 * sockets stay open, so a quiet party costs nothing. Everything that must
 * survive a sleep lives either on the socket (serializeAttachment: who it is)
 * or in storage (`state`: the room's few facts). Timers and rate-limit meters
 * live in memory only: a socket that keeps sending keeps the object awake, so
 * a flood can never use a sleep to reset its limits.
 *
 * The protocol is party/protocol.js. Trust: only worker.js opens a socket for
 * a client, after checking the Origin and a short-lived signed token, and it
 * hands over the verified claims in `x-party-claims` (readPartyClaims). The
 * room never trusts anything else. Nicknames and messages are never logged.
 *
 * Claims: { c cardId, s sid, n nickname, r 'h'|'g', st 1 = asks for the crown
 * seat, k colour, ip network tag, cl closing time in epoch seconds or 0 }.
 *
 * Life of a room: it begins with the first socket and ends at its closing
 * time (the party window, or 3 hours when the card has no date), when it has
 * been empty for 10 minutes, or when the host ends it. Ending sends `X`,
 * closes every socket with 4000 and wipes storage. A host-ended room leaves a
 * small tombstone (a timestamp, no personal data) until its closing time so
 * the party cannot be reopened by the same links.
 */

const STATE_KEY = "state";
const SOCKET_OPEN = 1;

const CLOSE_REASON = { 4000: "ended", 4001: "replaced", 4003: "removed", 4008: "policy", 4009: "full" };

/** A close code that may be sent in a close frame (1005 and 1006 may not). */
function echoCode(code) {
    return code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000;
}

function takeToken(meter, spec, now) {
    meter.tokens = Math.min(spec.burst, meter.tokens + ((now - meter.at) / 1000) * spec.perSec);
    meter.at = now;
    if (meter.tokens < 1) return false;
    meter.tokens -= 1;
    return true;
}

function newMeters(now) {
    return {
        cursor: { tokens: LIMITS.cursor.burst, at: now },
        emoji: { tokens: LIMITS.emoji.burst, at: now },
        confetti: { tokens: LIMITS.confetti.burst, at: now },
        strikes: 0,
        pings: 0,
    };
}

function upgradeResponse(client) {
    return new Response(null, {
        status: 101,
        webSocket: client,
        headers: { "Sec-WebSocket-Protocol": PARTY_PROTOCOL },
    });
}

function validClaims(claims) {
    return !!claims
        && typeof claims.c === "string"
        && isValidSid(claims.s)
        && typeof claims.n === "string"
        && (claims.r === "h" || claims.r === "g")
        && Number.isInteger(claims.k) && claims.k >= 0 && claims.k < LIMITS.colors
        && typeof claims.ip === "string" && /^[a-f0-9]{8}$/.test(claims.ip)
        && Number.isInteger(claims.cl) && claims.cl >= 0;
}

export class PartyRoom extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.state = null;
        this.meters = new Map(); // participant id → rate-limit meters
        this.identities = new WeakMap(); // socket → identity, a cache of the attachment
        this.left = new WeakSet(); // sockets whose departure was already handled
        this.pendingCursors = new Map(); // participant id → [x, y]
        this.cursorTimer = null;
        // Keepalives are answered without waking the object.
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
        ctx.blockConcurrencyWhile(async () => {
            this.state = (await ctx.storage.get(STATE_KEY)) || null;
        });
    }

    // ── Sockets in ────────────────────────────────────────────────────────

    async fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname !== "/ws") return new Response("Not found", { status: 404 });
        if (String(request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
            return new Response("Expected a WebSocket upgrade", { status: 426 });
        }
        const claims = readPartyClaims(request);
        if (!validClaims(claims)) return new Response("Forbidden", { status: 403 });

        const { 0: client, 1: server } = new WebSocketPair();
        // A socket that is turned away only has to deliver one frame and a close code. It is accepted the
        // plain way: a hibernatable one closed before its upgrade has left never tells the client.
        const turnAway = (code, frame) => {
            server.accept();
            if (frame) server.send(encodeFrame(frame));
            server.close(code, CLOSE_REASON[code]);
            return upgradeResponse(client);
        };

        const now = Date.now();
        if (this.state?.ended) {
            if (now < this.state.endedUntil && this.state.cardId === claims.c) return turnAway(CLOSE.ENDED, { t: "X", why: "host" });
            await this.wipe();
        }
        if (this.state && this.state.cardId !== claims.c) return turnAway(CLOSE.POLICY);
        if (this.state && now >= this.state.endAt) {
            await this.endRoom("time");
            return turnAway(CLOSE.ENDED, { t: "X", why: "time" });
        }
        if (claims.cl > 0 && now >= claims.cl * 1000) return turnAway(CLOSE.ENDED, { t: "X", why: "time" });

        if (!this.state) {
            this.state = {
                v: 1,
                cardId: claims.c,
                createdAt: now,
                endAt: claims.cl > 0 ? claims.cl * 1000 : now + PARTY_ANYTIME_SESSION_MS,
                nextP: 1,
                starSid: null,
                opened: false,
                blown: false,
                singAt: 0,
                bannedSids: [],
                bannedIps: [],
                emptySince: null,
            };
        }
        const state = this.state;

        // A removed guest's network stays out, but never the host, who often shares it with their guests.
        if (state.bannedSids.includes(claims.s) || (claims.r !== "h" && state.bannedIps.includes(claims.ip))) {
            return turnAway(CLOSE.REMOVED);
        }

        // The sockets already open (the one just accepted is not one of them).
        const others = this.openSockets().filter((ws) => ws !== server);
        const replaced = others.find((ws) => this.identityOf(ws)?.sid === claims.s);
        const rest = others.filter((ws) => ws !== replaced);
        if (rest.length >= LIMITS.sockets) return turnAway(CLOSE.FULL);
        if (rest.filter((ws) => this.identityOf(ws)?.ip === claims.ip).length >= LIMITS.socketsPerNetwork) {
            return turnAway(CLOSE.POLICY);
        }

        const old = replaced ? this.identityOf(replaced) : null;
        const star = claims.r !== "h" && claims.st === 1 && (!state.starSid || state.starSid === claims.s);
        if (star) state.starSid = claims.s;
        const identity = {
            sid: claims.s,
            p: old ? old.p : state.nextP++,
            n: claims.n,
            r: claims.r,
            s: star ? 1 : 0,
            k: claims.k,
            ip: claims.ip,
            mu: old?.mu ? 1 : 0,
        };
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment(identity);
        this.identities.set(server, identity);
        if (!this.meters.has(identity.p)) this.meters.set(identity.p, newMeters(now));

        // A newer socket of the same device takes over quietly: same id, no leave and join.
        if (replaced) {
            const retired = { ...old, rep: 1 };
            replaced.serializeAttachment(retired);
            this.identities.set(replaced, retired);
            try {
                replaced.close(CLOSE.REPLACED, CLOSE_REASON[CLOSE.REPLACED]);
            } catch {
                // already closing
            }
        }

        state.emptySince = null;
        await this.save();
        await this.scheduleAlarm();

        server.send(encodeFrame({
            t: "hi",
            me: participantView(identity),
            peers: rest.map((ws) => this.identityOf(ws)).filter(Boolean).map(participantView),
            now,
            cl: state.endAt,
            opened: state.opened,
            blown: state.blown,
            sing: now < state.singAt + LIMITS.singWindowMs ? { at: state.singAt } : null,
        }));
        if (!replaced) this.broadcast({ t: "j", u: participantView(identity) }, server);

        return upgradeResponse(client);
    }

    // ── Sockets: messages, closes ─────────────────────────────────────────

    async webSocketMessage(ws, message) {
        const me = this.identityOf(ws);
        if (!me || me.rep || !this.state || this.state.ended) return;
        try {
            await this.handle(ws, me, message);
        } catch (err) {
            console.error("[PartyRoom] message handler failed:", err?.message || err);
        }
    }

    async handle(ws, me, message) {
        const parsed = parseClientFrame(message, { host: me.r === "h" });
        if (!parsed.ok) {
            // Oversize and binary frames are never legitimate; anything else is a strike.
            if (parsed.reason === "size" || parsed.reason === "binary") ws.close(CLOSE.POLICY, CLOSE_REASON[CLOSE.POLICY]);
            else this.strike(ws, me);
            return;
        }
        const { msg } = parsed;
        const now = Date.now();
        const meters = this.meters.get(me.p) || this.meters.set(me.p, newMeters(now)).get(me.p);
        const state = this.state;

        // A muted guest keeps their seat but nothing they do reaches anyone.
        if (me.mu && (msg.t === "c" || msg.t === "e" || msg.t === "f")) return;

        switch (msg.t) {
            case "c":
                // Pointers over the limit are dropped quietly: clients already throttle themselves.
                if (!takeToken(meters.cursor, LIMITS.cursor, now)) return;
                this.pendingCursors.set(me.p, [msg.x, msg.y]);
                if (!this.cursorTimer) {
                    this.cursorTimer = setTimeout(() => {
                        this.cursorTimer = null;
                        this.flushCursors();
                    }, LIMITS.cursorBatchMs);
                }
                return;
            case "e":
                if (!takeToken(meters.emoji, LIMITS.emoji, now)) return this.strike(ws, me);
                this.broadcast({ t: "E", p: me.p, k: msg.k }, ws);
                return;
            case "f":
                if (!takeToken(meters.confetti, LIMITS.confetti, now)) return this.strike(ws, me);
                this.broadcast({ t: "F", p: me.p }, ws);
                return;
            case "o":
            case "b": {
                const flag = msg.t === "o" ? "opened" : "blown";
                if (!me.s || state[flag]) return;
                state[flag] = true;
                await this.save();
                this.broadcast({ t: msg.t === "o" ? "O" : "B", p: me.p }, ws);
                return;
            }
            case "p":
                if (meters.pings >= LIMITS.clockPings) return;
                meters.pings += 1;
                ws.send(encodeFrame({ t: "P", c: msg.c, s: now }));
                return;
            case "s":
                if (now < state.singAt + LIMITS.singWindowMs) return; // one song at a time
                state.singAt = now + LIMITS.singLeadMs;
                await this.save();
                this.broadcast({ t: "S", at: state.singAt });
                return;
            case "m": {
                const target = this.socketOf(msg.p);
                const identity = target && this.identityOf(target);
                if (!identity || identity.r === "h") return;
                const next = { ...identity, mu: msg.on ? 1 : 0 };
                target.serializeAttachment(next);
                this.identities.set(target, next);
                if (msg.on) this.pendingCursors.delete(identity.p);
                target.send(encodeFrame({ t: "M", on: !!msg.on }));
                return;
            }
            case "k": {
                const target = this.socketOf(msg.p);
                const identity = target && this.identityOf(target);
                if (!identity || identity.r === "h") return;
                if (!state.bannedSids.includes(identity.sid)) state.bannedSids.push(identity.sid);
                if (!state.bannedIps.includes(identity.ip)) state.bannedIps.push(identity.ip);
                await this.save();
                target.send(encodeFrame({ t: "K" }));
                target.close(CLOSE.REMOVED, CLOSE_REASON[CLOSE.REMOVED]);
                return;
            }
            case "x":
                await this.endRoom("host", { tombstone: true });
                return;
        }
    }

    strike(ws, me) {
        const meters = this.meters.get(me.p);
        if (!meters) return;
        meters.strikes += 1;
        if (meters.strikes >= LIMITS.strikes) ws.close(CLOSE.POLICY, CLOSE_REASON[CLOSE.POLICY]);
    }

    async webSocketClose(ws, code) {
        try {
            ws.close(echoCode(code), "bye");
        } catch {
            // already closed
        }
        await this.leave(ws);
    }

    async webSocketError(ws) {
        await this.leave(ws);
    }

    async leave(ws) {
        if (this.left.has(ws)) return;
        this.left.add(ws);
        const me = this.identityOf(ws);
        const state = this.state;
        if (!me || me.rep || !state || state.ended) return;

        this.meters.delete(me.p);
        this.pendingCursors.delete(me.p);
        this.broadcast({ t: "l", p: me.p }, ws);
        if (this.openSockets().every((other) => other === ws)) {
            state.emptySince = Date.now();
            await this.save();
            await this.scheduleAlarm();
        }
    }

    // ── Time ──────────────────────────────────────────────────────────────

    async alarm() {
        const state = this.state;
        if (!state) return;
        const now = Date.now();
        if (state.ended) {
            if (now >= state.endedUntil) await this.wipe();
            else await this.ctx.storage.setAlarm(state.endedUntil);
            return;
        }
        if (now >= state.endAt) return this.endRoom("time");
        if (state.emptySince && now >= state.emptySince + PARTY_EMPTY_CLOSE_MS && this.openSockets().length === 0) {
            return this.endRoom("empty");
        }
        await this.scheduleAlarm();
    }

    /** One alarm: the earlier of the closing time and the end of the empty grace period. */
    async scheduleAlarm() {
        const state = this.state;
        if (!state || state.ended) return;
        const emptyAt = state.emptySince ? state.emptySince + PARTY_EMPTY_CLOSE_MS : Infinity;
        await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, Math.min(state.endAt, emptyAt)));
    }

    async endRoom(why, { tombstone = false } = {}) {
        const cardId = this.state?.cardId;
        const until = tombstone && this.state ? this.state.endAt : 0;
        const frame = encodeFrame({ t: "X", why });
        for (const ws of this.ctx.getWebSockets()) {
            this.left.add(ws);
            try {
                ws.send(frame);
                ws.close(CLOSE.ENDED, CLOSE_REASON[CLOSE.ENDED]);
            } catch {
                // already closed
            }
        }
        await this.wipe();
        if (until > Date.now()) {
            this.state = { v: 1, ended: true, cardId, endedUntil: until };
            await this.save();
            await this.ctx.storage.setAlarm(until);
        }
    }

    /** Forget everything: storage, alarm and every in-memory trace of the room. */
    async wipe() {
        if (this.cursorTimer) clearTimeout(this.cursorTimer);
        this.cursorTimer = null;
        this.pendingCursors.clear();
        this.meters.clear();
        this.state = null;
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    async save() {
        await this.ctx.storage.put(STATE_KEY, this.state);
    }

    openSockets() {
        return this.ctx.getWebSockets().filter((ws) => ws.readyState === SOCKET_OPEN);
    }

    identityOf(ws) {
        let identity = this.identities.get(ws);
        if (!identity) {
            identity = ws.deserializeAttachment() || null;
            if (identity) this.identities.set(ws, identity);
        }
        return identity;
    }

    socketOf(participantId) {
        return this.openSockets().find((ws) => {
            const identity = this.identityOf(ws);
            return identity && !identity.rep && identity.p === participantId;
        });
    }

    broadcast(message, except = null) {
        const frame = encodeFrame(message);
        for (const ws of this.openSockets()) {
            if (ws === except || this.identityOf(ws)?.rep) continue;
            try {
                ws.send(frame);
            } catch {
                // a socket that is closing; its close handler cleans up
            }
        }
    }

    /** Pointers go out in one frame per 66 ms, each person getting everyone's but their own. */
    flushCursors() {
        if (this.pendingCursors.size === 0) return;
        const moves = [...this.pendingCursors];
        this.pendingCursors.clear();
        for (const ws of this.openSockets()) {
            const identity = this.identityOf(ws);
            if (!identity || identity.rep) continue;
            const u = moves.filter(([p]) => p !== identity.p).map(([p, [x, y]]) => [p, x, y]);
            if (u.length === 0) continue;
            try {
                ws.send(encodeFrame({ t: "C", u }));
            } catch {
                // closing
            }
        }
    }

    // ── RPC (src/lib/party/roomClient.js, party/dev-worker.js) ────────────

    /**
     * Who is here, for the recipient's gate. The crown seat is not counted
     * (that is the recipient); `star` says whether it is taken. At most three
     * names, in join order.
     */
    async status() {
        const state = this.state;
        if (!state || state.ended) return { live: false, count: 0, names: [], star: false };
        const people = this.openSockets()
            .map((ws) => this.identityOf(ws))
            .filter((identity) => identity && !identity.rep);
        const guests = people.filter((identity) => !identity.s);
        return {
            live: guests.length > 0,
            count: guests.length,
            names: guests.slice(0, 3).map((identity) => identity.n),
            star: people.some((identity) => identity.s),
        };
    }
}
