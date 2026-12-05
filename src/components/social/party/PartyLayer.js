'use client';

import { useEffect, useRef, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import '../social.css';
import { celebrate } from '@/lib/motion';
import { track } from '@/lib/track';
import useReducedMotionFlag from '../useReducedMotionFlag';
import usePartySocket from './usePartySocket';
import { createPartyEffects } from './partyEffects';
import { simulatedStatus } from './simulatedParty';
import { formatWhen, joinedLine, liveLine, nextBoundary, partyColor, readSavedName, saveName, windowPhase } from './partyUtils';
import PartyEmojiBar from './PartyEmojiBar';
import PartyJoinSheet from './PartyJoinSheet';
import PartyPeopleSheet from './PartyPeopleSheet';
import SingAlong, { unlockSingAudio } from './SingAlong';

// One analytics bucket for every card, not one per card id.
const TRACK_PATH = '/b/[id]';
const NO_FRIENDS = { live: false, count: 0, names: [], star: false };
const STATUS_POLL_MS = 15_000;
const STATUS_POLL_LIMIT = 80;
const GATE_SETTLE_MS = 2500;
const EMOJI_GAP_MS = 550;
const CONFETTI_GAP_MS = 2200;
const JOIN_NOTE_GAP_MS = 3000;
const ANNOUNCE_MS = 3800;
// Join-sheet states: a guest who has not got in yet.
const JOINING = ['idle', 'joining', 'closed', 'nickname', 'off'];

const top = 'calc(max(8px, env(safe-area-inset-top)) + var(--ribbon-h, 0px) + 6px)';

const nameOf = (people, p) => {
    const person = people.find((entry) => entry.p === p);
    if (!person) return 'Someone';
    return person.sim ? `${person.n} (pretend)` : person.n;
};

function noticeFor(status, detail, guest) {
    switch (status) {
        case 'reconnecting': return { text: 'Reconnecting to the party…', busy: true };
        case 'lost': return { text: 'You were disconnected from the party.', rejoin: 'Rejoin' };
        case 'policy': return { text: 'You were disconnected from the party.', rejoin: 'Rejoin' };
        case 'left': return { text: 'You left the party.', rejoin: 'Rejoin' };
        case 'unavailable': return { text: "Live party isn't available on this connection. The card works as usual.", closable: true };
        case 'ended': return { text: 'The party is over. Thanks for coming!', closable: true };
        case 'removed': return { text: 'The host removed you from the party.', closable: true };
        case 'replaced': return { text: 'The party is open in another tab, so it moved there.', closable: true };
        case 'full': return { text: 'The party is full (20 people).', rejoin: 'Try again', closable: true };
        case 'closed': return guest ? null : { text: detail.opensAt ? `The party opens ${formatWhen(detail.opensAt)}.` : 'The party is not open right now.', closable: true };
        case 'off': return guest ? null : { text: 'This card has no live party.', closable: true };
        default: return null;
    }
}

/**
 * PartyLayer({ page, stage, recipientView, ownerView, partyGuest, simulated,
 *              clockOffset, dockH, onGateAsk })
 *
 * The live party room on a card (Group only). SocialLayer mounts it, lazily,
 * for a card whose `page.party` is set (or for a rehearsal / demo of a Group
 * card, `simulated`).
 *
 *   recipient (recipientView)  at the gate, with friends live: "🎉 Meera, Kabir
 *       and 3 others are here live" [Join them]; she takes the crown seat. Her
 *       gift tap and candle blow (window 'bgen:moment' open / candles) are
 *       announced to everyone.
 *   guest (partyGuest, ?party=1)  "Join the live party" sheet: a name, no camera
 *       or mic. Guests never count as views or candle blows (BirthdayExperience).
 *   host (ownerView)  joins when window 'bgen:party_host_join' fires (the
 *       owner card's "Join as host"); the dock reports 'bgen:party_status'
 *       { status, count } back.
 *   simulated  three labelled pretend friends, client only.
 *
 * In the room: "🎉 Live · 6" → people, Hide party effects, Leave (host: Mute,
 * Remove, Sing together, End). Pointers, emoji and confetti are effects;
 * reduced motion or "Hide party effects" leaves the people list, counts and
 * announcements. `onGateAsk(true)` tells SocialLayer this layer owns the
 * gate's one ask (or is still looking for friends, so the reaction ask waits).
 * `clockOffset` is server minus device time (ms).
 */
export default function PartyLayer({ page, stage, recipientView, ownerView, partyGuest, simulated, clockOffset = 0, dockH = 0, onGateAsk }) {
    const cardId = page.id;
    const recipientName = (page.recipientName || '').trim();
    const reduced = useReducedMotionFlag();
    const hosting = !!ownerView && !simulated;
    const win = page.party || null;

    const [people, setPeopleState] = useState([]);
    const [meId, setMeId] = useState(-1);
    const [announcements, setAnnouncements] = useState([]);
    const [sing, setSing] = useState(null);
    const [muted, setMuted] = useState(false);
    const [effectsHidden, setEffectsHidden] = useState(false);
    // The room visit the people list was opened in: a new visit (after a rejoin) starts with it shut.
    const [visit, setVisit] = useState(0);
    const [peopleOpenIn, setPeopleOpenIn] = useState(-1);
    const [joinDismissed, setJoinDismissed] = useState(false);
    const [noticeClosed, setNoticeClosed] = useState('');
    const [gate, setGate] = useState(() => (simulated ? simulatedStatus(recipientName) : NO_FRIENDS));
    const [gateSettled, setGateSettled] = useState(false);
    const [phase, setPhase] = useState(() => windowPhase(win, Date.now() + clockOffset));
    const [savedName] = useState(() => readSavedName());

    const peopleRef = useRef([]);
    const peakRef = useRef(0);
    const fxRef = useRef(null);
    const partyRef = useRef(null);
    const effectsOnRef = useRef(false);
    const seqRef = useRef(0);
    const joinNoteRef = useRef({ last: 0, names: [], timer: 0 });
    const lastRef = useRef({ emoji: 0, confetti: 0, burst: 0 });

    const setPeople = (next) => {
        peopleRef.current = next;
        peakRef.current = Math.max(peakRef.current, next.length);
        setPeopleState(next);
    };

    const announce = (text) => {
        if (!text) return;
        seqRef.current += 1;
        const id = seqRef.current;
        setAnnouncements((list) => [...list.slice(-1), { id, text }]);
        window.setTimeout(() => setAnnouncements((list) => list.filter((entry) => entry.id !== id)), ANNOUNCE_MS);
    };

    // People joining: at most one announcement per 3 s, names gathered into one line.
    const noteJoin = (name) => {
        const note = joinNoteRef.current;
        note.names.push(name);
        if (note.timer) return;
        const wait = Math.max(0, note.last + JOIN_NOTE_GAP_MS - performance.now());
        note.timer = window.setTimeout(() => {
            note.timer = 0;
            note.last = performance.now();
            announce(joinedLine(note.names.splice(0)));
        }, wait);
    };

    const burst = (kind, origin) => {
        if (!effectsOnRef.current) return;
        const last = lastRef.current;
        const now = performance.now();
        if (now - last.burst < 700) return;
        last.burst = now;
        celebrate(kind, { origin: origin || { x: 0.15 + Math.random() * 0.7, y: 0.85 } });
    };

    const handleMessage = (msg) => {
        switch (msg.t) {
            case 'hi': {
                const everyone = [msg.me, ...(Array.isArray(msg.peers) ? msg.peers : [])].map((person) => ({ ...person }));
                setPeople(everyone);
                setVisit((n) => n + 1);
                setMeId(msg.me.p);
                setMuted(!!msg.me.m);
                // Joining while "Happy Birthday" is still ahead: sing with everyone.
                const clock = partyRef.current ? partyRef.current.serverNow() : Date.now();
                if (msg.sing && Number.isFinite(msg.sing.at) && msg.sing.at > clock - 500) setSing({ at: msg.sing.at });
                break;
            }
            case 'j':
                if (msg.u && Number.isInteger(msg.u.p)) {
                    setPeople([...peopleRef.current.filter((person) => person.p !== msg.u.p), { ...msg.u }]);
                    noteJoin(msg.u.sim ? `${msg.u.n} (pretend)` : msg.u.n);
                }
                break;
            case 'l':
                fxRef.current?.remove(msg.p);
                setPeople(peopleRef.current.filter((person) => person.p !== msg.p));
                break;
            case 'C':
                if (Array.isArray(msg.u)) fxRef.current?.cursors(msg.u);
                break;
            case 'E':
                fxRef.current?.emoji(msg.p, msg.k);
                break;
            case 'F':
                burst('small');
                break;
            case 'O':
                announce(`${nameOf(peopleRef.current, msg.p)} is opening it! 🎁`);
                burst('gift', { x: 0.5, y: 0.7 });
                break;
            case 'B':
                announce(`${nameOf(peopleRef.current, msg.p)} blew out the candles! 🎂`);
                burst('candles', { x: 0.5, y: 0.7 });
                break;
            case 'S':
                if (Number.isFinite(msg.at)) setSing({ at: msg.at });
                break;
            case 'M':
                setMuted(!!msg.on);
                announce(msg.on ? 'The host muted your reactions for now.' : 'The host unmuted you.');
                break;
            default:
                break;
        }
    };

    const party = usePartySocket({
        cardId,
        simulated: !!simulated,
        simName: recipientName || 'You',
        pointers: !reduced,
        onMessage: handleMessage,
    });
    const { status, detail } = party;
    const live = status === 'live';
    const inRoom = live || status === 'away';
    const effectsOn = live && !reduced && !effectsHidden;
    const me = people.find((person) => person.p === meId) || null;
    const isStar = !!me && me.s === 1;
    const isHost = !!me && me.r === 'h';

    useEffect(() => {
        partyRef.current = party;
        effectsOnRef.current = effectsOn;
    });

    // ── When the party can be joined ────────────────────────────────────────

    useEffect(() => {
        if (!win || simulated) return undefined;
        let timer = 0;
        const arm = () => {
            const now = Date.now() + clockOffset;
            const next = nextBoundary(win, now);
            if (next === null) return;
            timer = window.setTimeout(() => {
                setPhase(windowPhase(win, Date.now() + clockOffset));
                arm();
            }, Math.min(Math.max(next - now, 0) + 100, 6 * 3600 * 1000));
        };
        arm();
        return () => window.clearTimeout(timer);
    }, [win, clockOffset, simulated]);

    // The recipient's gate: is anyone here yet?
    const watchGate = !!recipientView && !simulated && stage === 'gate' && phase === 'open' && status === 'idle';
    useEffect(() => {
        if (!watchGate) return undefined;
        let alive = true;
        let polls = 0;
        const poll = async () => {
            polls += 1;
            if (polls > STATUS_POLL_LIMIT) return;
            try {
                const response = await fetch(`/api/party/${encodeURIComponent(cardId)}/status`, { cache: 'no-store' });
                const data = await response.json();
                if (alive && data?.success) {
                    setGate({ live: !!data.live, count: data.count | 0, names: Array.isArray(data.names) ? data.names : [], star: !!data.star });
                }
            } catch {
                // offline: the gate simply shows no ask
            }
            if (alive) setGateSettled(true);
        };
        // A slow answer must not hold the reaction ask back for long.
        const settleTimer = window.setTimeout(() => setGateSettled(true), GATE_SETTLE_MS);
        poll();
        const timer = window.setInterval(poll, STATUS_POLL_MS);
        const onVisible = () => {
            if (document.visibilityState === 'visible') poll();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            alive = false;
            window.clearTimeout(settleTimer);
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [watchGate, cardId]);

    const showGateAsk = (!!recipientView || !!simulated) && stage === 'gate' && status === 'idle' && gate.live && gate.count > 0 && (simulated || phase === 'open');
    // While the first look at the room is pending the gate stays quiet too, so the reaction ask never flashes and gets replaced.
    const gateBusy = showGateAsk || (watchGate && !gateSettled);
    useEffect(() => {
        onGateAsk?.(gateBusy);
    }, [gateBusy, onGateAsk]);

    // The owner card's "Join as host".
    useEffect(() => {
        if (!hosting) return undefined;
        const onHost = () => {
            const current = partyRef.current;
            if (!current || current.status === 'live' || current.status === 'joining') return;
            unlockSingAudio();
            current.join({ host: true });
        };
        window.addEventListener('bgen:party_host_join', onHost);
        return () => window.removeEventListener('bgen:party_host_join', onHost);
    }, [hosting]);

    // …and the dock hears back.
    const count = people.length;
    useEffect(() => {
        if (!hosting) return;
        try {
            window.dispatchEvent(new CustomEvent('bgen:party_status', { detail: { status, count } }));
        } catch {
            // no window events
        }
    }, [hosting, status, count]);

    // ── Effects: pointers, emoji, confetti ──────────────────────────────────

    useEffect(() => {
        if (!effectsOn) return undefined;
        const fx = createPartyEffects({
            colorOf: (p) => partyColor(peopleRef.current.find((person) => person.p === p)?.k),
            nameOf: (p) => nameOf(peopleRef.current, p),
        });
        fxRef.current = fx;
        return () => {
            fxRef.current = null;
            fx?.destroy();
        };
    }, [effectsOn]);

    // My pointer, at most 10 times a second and only when it moved. A touch is a spark: others see
    // a ripple where a finger landed.
    useEffect(() => {
        if (!effectsOn || muted) return undefined;
        const main = document.querySelector('main.bgc-main');
        if (!main) return undefined;
        let sentAt = 0;
        let lastX = -1;
        let lastY = -1;
        const onPointer = (event) => {
            const now = performance.now();
            if (now - sentAt < 100) return;
            const box = main.getBoundingClientRect();
            if (!box.width || !box.height) return;
            const x = (event.clientX - box.left) / box.width;
            const y = (event.clientY - box.top) / box.height;
            if (x < 0 || x > 1 || y < 0 || y > 1) return;
            if (Math.abs(x - lastX) < 0.004 && Math.abs(y - lastY) < 0.004) return;
            sentAt = now;
            lastX = x;
            lastY = y;
            partyRef.current?.send({ t: 'c', x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
        };
        document.addEventListener('pointermove', onPointer, { passive: true });
        document.addEventListener('pointerdown', onPointer, { passive: true });
        return () => {
            document.removeEventListener('pointermove', onPointer);
            document.removeEventListener('pointerdown', onPointer);
        };
    }, [effectsOn, muted]);

    // The crown seat's gift tap and candle blow are the party's big moments.
    useEffect(() => {
        if (!live || !isStar) return undefined;
        const onMoment = (event) => {
            const kind = event?.detail?.kind;
            if (kind === 'open') {
                // Inside the gift tap: the one moment the sing-along's audio may be unlocked.
                unlockSingAudio();
                partyRef.current?.send({ t: 'o' });
            } else if (kind === 'candles') {
                partyRef.current?.send({ t: 'b' });
            }
        };
        window.addEventListener('bgen:moment', onMoment);
        return () => window.removeEventListener('bgen:moment', onMoment);
    }, [live, isStar]);

    // ── Actions ─────────────────────────────────────────────────────────────

    const joinThem = () => {
        unlockSingAudio();
        party.join({ star: true });
    };
    const guestJoin = (name) => {
        saveName(name);
        unlockSingAudio();
        party.join({ nickname: name });
    };
    const sendEmoji = (k) => {
        const now = performance.now();
        if (now - lastRef.current.emoji < EMOJI_GAP_MS) return;
        lastRef.current.emoji = now;
        unlockSingAudio();
        if (party.send({ t: 'e', k })) fxRef.current?.emoji(meId, k);
    };
    const sendConfetti = () => {
        const now = performance.now();
        if (now - lastRef.current.confetti < CONFETTI_GAP_MS) return;
        lastRef.current.confetti = now;
        if (party.send({ t: 'f' })) burst('small');
    };
    const mutePerson = (p, on) => {
        if (party.send({ t: 'm', p, on })) setPeople(peopleRef.current.map((person) => (person.p === p ? { ...person, m: on ? 1 : 0 } : person)));
    };
    const removePerson = (p) => {
        party.send({ t: 'k', p });
    };
    const endParty = () => {
        track('party_host_end', { path: TRACK_PATH, label: `peak:${Math.min(peakRef.current, 99)}` });
        party.send({ t: 'x' });
    };

    // ── What is on screen ───────────────────────────────────────────────────

    const guestSheet = !!partyGuest && !simulated && !joinDismissed && JOINING.includes(status);
    const guestChip = !!partyGuest && !simulated && joinDismissed && JOINING.includes(status);
    const notice = noticeClosed === status ? null : noticeFor(status, detail, !!partyGuest && !simulated && !joinDismissed);
    const joinError = status === 'nickname' ? detail.reason : status === 'closed' ? 'closed' : status === 'off' ? 'off' : status === 'full' ? 'full' : '';
    const canJoin = phase !== 'before';
    const opensAt = status === 'closed' ? detail.opensAt : win?.opensAt || null;
    const latest = announcements[announcements.length - 1];

    return (
        <>
            <p className="sr-only" role="status" aria-live="polite">{latest ? latest.text : ''}</p>

            {showGateAsk ? (
                <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[46] flex justify-center px-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
                    <section aria-label="Live party" className="bgc-solid pointer-events-auto w-full max-w-[420px] rounded-2xl p-3.5 shadow-lift">
                        <p className="m-0 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
                            <span aria-hidden="true" className="mr-1.5">🎉</span>
                            {liveLine(gate)}
                        </p>
                        {simulated ? <p className="bgc-muted m-0 mt-1 text-xs">Preview: these friends are pretend.</p> : null}
                        <button type="button" onClick={joinThem} className="bgc-btn bgc-btn-accent mt-2.5 h-11 w-full px-4 text-sm">
                            Join them
                        </button>
                    </section>
                </div>
            ) : null}

            {inRoom ? (
                <div className="pointer-events-none fixed left-3 z-[45]" style={{ top }}>
                    <button
                        type="button"
                        onClick={() => setPeopleOpenIn(visit)}
                        aria-label={`Live party, ${count} here. Open the list of people`}
                        className="bgc-solid bgc-focus pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold shadow-lift"
                    >
                        <span aria-hidden="true">🎉</span>
                        <span>Live · {count}</span>
                    </button>
                </div>
            ) : null}

            {!inRoom && notice ? (
                <div className="pointer-events-none fixed left-3 z-[45] max-w-[min(340px,calc(100vw-24px))]" style={{ top }}>
                    <section role="status" className="bgc-solid pointer-events-auto flex items-center gap-1 rounded-2xl py-1 pl-3.5 pr-1 shadow-lift">
                        <p className="m-0 min-w-0 flex-1 py-2 text-sm font-semibold leading-snug">{notice.text}</p>
                        {notice.rejoin ? (
                            <button type="button" onClick={() => party.rejoin()} className="bgc-btn bgc-btn-ghost h-11 shrink-0 px-3 text-sm">
                                <RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />
                                {notice.rejoin}
                            </button>
                        ) : null}
                        {notice.closable || notice.rejoin ? (
                            <button type="button" onClick={() => setNoticeClosed(status)} aria-label="Dismiss" className="bgc-focus bgc-muted grid h-11 w-11 shrink-0 place-items-center rounded-full">
                                <X size={18} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                        ) : null}
                    </section>
                </div>
            ) : null}

            {guestChip ? (
                <div className="pointer-events-none fixed left-3 z-[45]" style={{ top }}>
                    <button type="button" onClick={() => setJoinDismissed(false)} className="bgc-solid bgc-focus pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold shadow-lift">
                        <span aria-hidden="true">🎉</span>
                        <span>Join the live party</span>
                    </button>
                </div>
            ) : null}

            <div className="pointer-events-none fixed inset-x-0 z-[46] flex flex-col items-center gap-1.5 px-3" style={{ top: `calc(${top} + 52px)` }} aria-hidden="true">
                {announcements.map((entry) => (
                    <p key={entry.id} className="bgen-pt-toast bgc-solid m-0 max-w-[340px] rounded-full px-4 py-2 text-center text-sm font-semibold shadow-lift [overflow-wrap:anywhere]">
                        {entry.text}
                    </p>
                ))}
            </div>

            {live ? <PartyEmojiBar onEmoji={sendEmoji} onConfetti={sendConfetti} muted={muted} dockH={dockH} /> : null}

            {sing && inRoom ? (
                <SingAlong
                    key={sing.at}
                    at={sing.at}
                    serverNow={party.serverNow}
                    name={recipientName}
                    music={page.music}
                    onDone={() => setSing(null)}
                />
            ) : null}

            {partyGuest && !simulated ? (
                <PartyJoinSheet
                    open={guestSheet}
                    onClose={() => setJoinDismissed(true)}
                    initialName={savedName}
                    busy={status === 'joining'}
                    error={joinError}
                    opensAt={opensAt}
                    canJoin={canJoin}
                    onJoin={guestJoin}
                />
            ) : null}

            <PartyPeopleSheet
                open={peopleOpenIn === visit && inRoom}
                onClose={() => setPeopleOpenIn(-1)}
                people={[...people].sort((a, b) => (b.r === 'h') - (a.r === 'h') || (b.s || 0) - (a.s || 0) || a.p - b.p)}
                meId={meId}
                isHost={isHost}
                reduced={reduced}
                effectsHidden={effectsHidden}
                singing={!!sing}
                onToggleEffects={() => setEffectsHidden((value) => !value)}
                onLeave={() => party.leave()}
                onMute={mutePerson}
                onRemove={removePerson}
                onSing={() => party.send({ t: 's' })}
                onEnd={endParty}
            />
        </>
    );
}
