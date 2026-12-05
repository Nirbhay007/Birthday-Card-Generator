'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowLeft, MessageCircle, RotateCcw } from 'lucide-react';
import AudioPlayer from '@/components/AudioPlayer';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import { usePrice } from '@/hooks/usePrice';
import { loadBuyerContact, pollOrderStatus, verifyPremiumPayment } from '@/lib/payments';
import { prefersReducedMotion } from '@/lib/motion';
import { track } from '@/lib/track';
import { TRACKS, PREMIUM_TRACKS, getTrackSrc } from '@/lib/music';
import PremiumExperience from './PremiumExperience';
import Paywall, { PENDING_ORDER_KEY } from './Paywall';
import StudioBar from './StudioBar';
import CursorGlow from './CursorGlow';
import CustomizePanel, { EMPTY_CUSTOM, MAX_REASONS } from './CustomizePanel';
import SupportCard from './SupportCard';
import Starfield from './Starfield';
import { getOccasion } from './occasions';
import { PTHEME_IDS, paletteFor } from './looks';
import { REL_IDS, getTone } from './relationships';

// Only buyers ever see this, and only after paying: load it on demand. It
// takes the paywall's place below the editor, so the placeholder matches
// the real panel's height and nothing above the fold ever moves.
const GiftReadyPanel = dynamic(() => import('./GiftReadyPanel'), {
    ssr: false,
    loading: () => (
        <div className="mx-auto mt-6 max-w-2xl px-4" aria-hidden="true">
            <div className="h-[720px] rounded-[2rem] border border-velvet-line bg-velvet-2 sm:h-[690px]" />
        </div>
    ),
});

const DEVICE_KEY = 'bgen-premium-unlocked-v1'; // session receipt, bound to the recipient
const KEYS_KEY = 'bgen-premium-keys-v1'; // every remembered magic-link key (array)
// Keys this device only RECEIVED (a gift link or an edit link), mapped to the
// recipient they opened for. They reopen that universe and nothing else, so
// "Make one back" or a rename never turns someone's gift into a free studio.
// Keys bought on this device are never in this map.
const GIFTS_KEY = 'bgen-premium-gifts-v1';
const SNAP_KEY = 'bgen-premium-studio-v1'; // last paid universe's params (never a key)
const SNAP_PARAMS = ['occasion', 'to', 'from', 'age', 'msg', 'rs', 'vs', 'theme', 'music', 'musicUrl', 'musicName', 'for', 'mode', 'photo', 'pics'];
const KEY_RE = /^unlock_[0-9a-f]{48}$/;
const MAX_KEY_CHECKS = 5;
const CHECK_MIN_MS = 300;
// The preview needs a name to feel real. This sample is display-only: it is
// never sent, never paid for, and checkout asks for the real names first.
const SAMPLE_TO = 'Aisha';
// Test-mode unlocks only exist where the server allows test payments.
const TEST_RECEIPTS = process.env.NODE_ENV !== 'production';

/** Same normalisation the server applies to boundTo (trimmed, lowercased). */
function normName(v) {
    return String(v || '').trim().toLowerCase().slice(0, 60);
}

function readStoredKeys() {
    try {
        const arr = JSON.parse(localStorage.getItem(KEYS_KEY) || '[]');
        return Array.isArray(arr) ? arr.filter((k) => typeof k === 'string' && KEY_RE.test(k)) : [];
    } catch {
        return [];
    }
}

function readGiftMap() {
    try {
        const obj = JSON.parse(localStorage.getItem(GIFTS_KEY) || '{}');
        return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch {
        return {};
    }
}

function isReceived(key, map = readGiftMap()) {
    return Object.prototype.hasOwnProperty.call(map, key);
}

function rememberKey(key) {
    if (!KEY_RE.test(String(key || ''))) return;
    try {
        const keys = readStoredKeys();
        if (!keys.includes(key)) localStorage.setItem(KEYS_KEY, JSON.stringify([...keys, key]));
    } catch { }
}

/** A key paid for on this device: it serves the studio for its bound name. */
function rememberOwnedKey(key) {
    if (!KEY_RE.test(String(key || ''))) return;
    rememberKey(key);
    try {
        const map = readGiftMap();
        if (isReceived(key, map)) {
            delete map[key];
            localStorage.setItem(GIFTS_KEY, JSON.stringify(map));
        }
    } catch { }
}

/**
 * A key opened from a link (a gift, or an edit link): remembered, but only
 * for the recipient it opened for. A key this device bought stays owned.
 */
function rememberReceivedKey(key, to) {
    if (!KEY_RE.test(String(key || ''))) return;
    try {
        const owned = readStoredKeys().includes(key) && !isReceived(key);
        if (!owned) {
            const map = readGiftMap();
            if (!isReceived(key, map)) {
                map[key] = normName(to);
                localStorage.setItem(GIFTS_KEY, JSON.stringify(map));
            }
        }
    } catch { }
    rememberKey(key);
}

/**
 * Stored keys worth checking for this recipient, newest first: keys bought
 * here, plus keys received for this same name. Received keys for other
 * names never count (and never push the buyer's own key out of the window).
 */
function studioKeysFor(norm) {
    const map = readGiftMap();
    return readStoredKeys()
        .reverse()
        .filter((k) => !isReceived(k, map) || map[k] === norm)
        .slice(0, MAX_KEY_CHECKS);
}

/**
 * → 'ok' | 'bad' | 'offline'. Every key check carries the recipient name; a
 * nameless check never counts (the server cannot bind it to anyone).
 */
async function checkKey(key, to) {
    if (!normName(to)) return 'bad';
    try {
        const d = await verifyPremiumPayment({ provider: 'key', key, to });
        return d?.success ? 'ok' : 'bad';
    } catch (e) {
        return e?.code === 'VERIFY_UNKNOWN' ? 'offline' : 'bad';
    }
}

/**
 * The studio query string of a same-origin /premium snapshot (never a key),
 * or '' when the snapshot is missing, foreign or nameless.
 */
function snapshotQuery(url) {
    if (typeof url !== 'string' || !url) return '';
    try {
        const u = new URL(url, window.location.origin);
        if (u.origin !== window.location.origin || u.pathname !== '/premium') return '';
        const q = new URLSearchParams();
        for (const k of SNAP_PARAMS) {
            const v = u.searchParams.get(k);
            if (v) q.set(k, v);
        }
        return q.get('to') ? q.toString() : '';
    } catch {
        return '';
    }
}

function viewOnce(event) {
    try {
        const k = `bgen-viewonce:${event}`;
        if (sessionStorage.getItem(k)) return;
        sessionStorage.setItem(k, '1');
    } catch { }
    track(event);
}

function padReasons(list) {
    const rs = (list || []).map((r) => ({ t: String(r?.t || ''), d: String(r?.d || '') })).slice(0, MAX_REASONS);
    while (rs.length < 3) rs.push({ t: '', d: '' });
    return rs;
}

function padVows(list) {
    const vs = (list || []).map((v) => String(v || '')).slice(0, 3);
    while (vs.length < 3) vs.push('');
    return vs;
}

/**
 * A gift link that cannot open (made for another name, cut off in a chat,
 * or no connection to check it). The recipient gets a calm dead end with a
 * way to ask for it again: never the studio, a price or the paywall.
 */
function GiftLinkProblem({ kind, from, onRetry }) {
    const sender = String(from || '').trim();
    const offline = kind === 'unreachable';
    const waText = `Hi${sender ? ` ${sender}` : ''}, the link you sent me did not open. Could you send it again?`;
    return (
        <section className="prm-gate prm-root" aria-labelledby="prm-gate-title">
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                <Starfield className="h-full w-full" />
            </div>
            <div className="relative z-10 mx-auto w-full max-w-md">
                <p className="prm-eyebrow mb-6 justify-center">A letter, sealed for you</p>
                <h1 id="prm-gate-title" className="prm-serif text-[2rem] font-semibold leading-tight text-[color:var(--prm-ink)] sm:text-4xl">
                    {offline ? 'We could not open your gift just yet' : 'This gift link could not be opened'}
                </h1>
                <p className="prm-lead mx-auto mt-4 max-w-sm" role="status">
                    {offline
                        ? 'The connection dropped while we checked the link. Check your signal, then try again.'
                        : 'That link did not unlock anything. It may have been cut off when it was copied, or it was made for someone else.'}
                </p>
                <div className="mx-auto mt-8 flex max-w-xs flex-col gap-2.5">
                    {offline ? (
                        <Button variant="velvet" size="lg" fullWidth onClick={onRetry} leading={<RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />}>
                            Try again
                        </Button>
                    ) : (
                        <Button
                            as="a"
                            href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            variant="whatsapp"
                            size="lg"
                            fullWidth
                            leading={<MessageCircle size={20} strokeWidth={1.75} aria-hidden="true" />}
                            className="!h-auto !whitespace-normal py-2.5 !leading-tight"
                        >
                            {sender ? `Ask ${sender.length > 16 ? `${sender.slice(0, 14)}…` : sender} to send it again` : 'Ask them to send it again'}
                        </Button>
                    )}
                    <Link href="/premium" prefetch={false} className="press prm-btn-quiet justify-center">
                        Make your own
                    </Link>
                </div>
                {!offline ? (
                    <div className="mx-auto mt-10 max-w-sm text-left">
                        <p className="text-center text-sm leading-relaxed text-[color:var(--prm-muted)]">Made this and paid already? Message us your payment ID and we will fix the link.</p>
                        <div className="mt-3">
                            <SupportCard compact />
                        </div>
                    </div>
                ) : null}
            </div>
        </section>
    );
}

/**
 * /premium: the Love Letter Universe. One page, two audiences.
 *
 * - Studio (the giver): StudioBar, a live preview behind the seal, the
 *   editor, the paywall. After paying: the "gift is ready" moment.
 * - Gift (the recipient, ?key=…): the universe only. Never the bar, the
 *   editor, a price, a lock or the paywall.
 *
 * - Owner edit (?key=…&edit=1): the buyer's way back into their studio on
 *   any device. It opens the studio for the key's own recipient only, so it
 *   grants nothing a key holder could not already see.
 *
 * Integrity: a key only counts once the server confirms it for this
 * recipient name; ?gift=1 alone never unlocks; stored keys are re-verified
 * against the current name on every visit; a key this device only received
 * reopens its own recipient and nobody else; the checkout snapshot is the
 * built magic link (the giver's real edits, with real names).
 */
export default function PremiumPage({
    to = '',
    from = '',
    message,
    age,
    occasion,
    unlockKey,
    ownerEdit = false,
    customReasons,
    customVows,
    initialPTheme,
    initialMusic,
    initialMusicUrl,
    initialMusicName,
    initialRel,
    initialPhotoUrl,
    initialPics,
    giftPreview,
    initialMode,
    fromBuilder = false,
}) {
    const deck = getOccasion(occasion);
    const { price } = usePrice();
    const unlockLabel = `Unlock everything for ${price('universe').label}`;

    // ---- Studio content ------------------------------------------------
    const [mode, setMode] = useState(() => (['cinema', 'keepsake'].includes(initialMode) ? initialMode : 'cinema'));
    const [ptheme, setPtheme] = useState(() => (PTHEME_IDS.includes(initialPTheme) ? initialPTheme : 'midnight'));
    const [music, setMusic] = useState(() => {
        const ids = [...PREMIUM_TRACKS.map((t) => t.id), ...TRACKS.map((t) => t.id), 'custom'];
        return ids.includes(initialMusic) ? initialMusic : 'beats';
    });
    const [musicUrl, setMusicUrl] = useState(() => initialMusicUrl || '');
    const [musicName, setMusicName] = useState(() => initialMusicName || '');
    const [rel, setRel] = useState(() => (REL_IDS.includes(initialRel) ? initialRel : ''));
    const [photoUrl, setPhotoUrl] = useState(() => {
        if (initialPhotoUrl) return initialPhotoUrl;
        try {
            return sessionStorage.getItem('prm_cinema_temp_photo') || null;
        } catch {
            return null;
        }
    });
    const [photos, setPhotos] = useState(() => (Array.isArray(initialPics) ? initialPics.filter((p) => typeof p === 'string' && p).slice(0, 12) : []));
    const [instantQuote, setInstantQuote] = useState(() => message || '');
    const [toName, setToName] = useState(to);
    const [fromName, setFromName] = useState(from);
    const [ageInput, setAgeInput] = useState(age ? String(age) : '');
    // The editor starts with whatever the link already carries.
    const [custom, setCustom] = useState(() => ({
        ...EMPTY_CUSTOM,
        letter: String(message || ''),
        reasons: padReasons(customReasons),
        vows: padVows(customVows),
    }));
    const [cinemaPlayerOpen, setCinemaPlayerOpen] = useState(false);
    const tone = getTone(rel);
    // Real names only ('' until the giver types one). Never a placeholder.
    const effTo = String(toName || '').trim() || to;
    const effFrom = String(fromName || '').trim() || from;
    const named = !!effTo;
    const showTo = effTo || SAMPLE_TO;
    const ageRaw = String(ageInput || '').trim();
    const parsedAge = /^\d{1,3}$/.test(ageRaw) ? parseInt(ageRaw, 10) : NaN;
    const effAge = ageRaw === '' ? age : Number.isFinite(parsedAge) && parsedAge >= 1 && parsedAge <= 120 ? parsedAge : null;
    // Letter precedence: the giver's edit, then the link's message.
    const effLetter = String(custom.letter || '').trim() || String(message || '').trim();

    // ---- Unlock state ----------------------------------------------------
    // checking | ok | offline (seen verified here before) | unreachable | bad | none
    const [keyState, setKeyState] = useState(unlockKey ? 'checking' : 'none');
    // idle | checking | done | offline (a saved unlock could not be checked:
    // never the paywall then, the payer must not pay twice)
    const [studioCheck, setStudioCheck] = useState('idle');
    const [verifiedKey, setVerifiedKey] = useState(null);
    // The stored key that verified on mount, and the name it verified for.
    // Renaming the recipient re-checks it (a bound key only opens its own
    // recipient; a key this device only received never follows a rename).
    const [storedHit, setStoredHit] = useState(null); // { key, okFor, okName }
    const [sessionKey, setSessionKey] = useState(null);
    const [sessionUnlock, setSessionUnlock] = useState(null); // { kind: 'test' | 'no-receipt' }
    const [deviceReceipt, setDeviceReceipt] = useState(null); // 'test' | 'no-receipt' | null
    const [freshUnlock, setFreshUnlock] = useState(false);
    const [forceGift, setForceGift] = useState(false);
    const [banner, setBanner] = useState(null); // { to, href }
    const [bannerDismissed, setBannerDismissed] = useState(false);
    const [buyerEmail, setBuyerEmail] = useState('');
    // A paid order whose receipt did not persist: { orderId, pollToken }. The
    // page keeps asking for the key the webhook mints (see lateKey below).
    const [lateOrder, setLateOrder] = useState(null);
    // Checkout asked for a missing name: 'to' | 'from' | null.
    const [namesNudge, setNamesNudge] = useState(null);
    const keyChecked = useRef(false);
    const studioChecked = useRef(false);

    const giftLink = !!unlockKey && !ownerEdit;
    const giftKeyLive = giftLink && (keyState === 'checking' || keyState === 'ok' || keyState === 'offline');
    const giftProblem = giftLink && (keyState === 'bad' || keyState === 'unreachable') ? keyState : null;
    const studioUnlocked = !!sessionKey || !!verifiedKey || !!sessionUnlock || !!deviceReceipt;
    const giftMode = giftKeyLive || ((giftPreview || forceGift) && studioUnlocked);
    const unlocked = giftKeyLive ? true : studioUnlocked;
    const shareKey = sessionKey || verifiedKey;
    // While a renamed recipient is being re-checked, never pair the new name
    // with the old key: that link would not open.
    const bindingPending = !sessionKey && !!verifiedKey && !!storedHit && normName(effTo) !== storedHit.okFor;
    const linkKey = bindingPending ? null : shareKey;
    const editLinkChecking = ownerEdit && !!unlockKey && keyState === 'checking';
    const checking = !giftKeyLive && (studioCheck === 'checking' || editLinkChecking);
    // The stored-key check is for studio visits (and an edit link that failed).
    const storedCheckReady = !unlockKey || (ownerEdit && (keyState === 'bad' || keyState === 'unreachable'));

    const buildStudioParams = useCallback(
        (key) => {
            const p = new URLSearchParams();
            p.set('occasion', deck.id);
            if (effTo) p.set('to', effTo);
            if (effFrom) p.set('from', effFrom);
            if (effAge) p.set('age', String(effAge));
            if (effLetter) p.set('msg', effLetter.slice(0, 800));
            const rs = (custom.reasons || [])
                .filter((r) => (r.t || '').trim() || (r.d || '').trim())
                .slice(0, MAX_REASONS)
                .map((r) => ({ t: r.t.trim(), d: r.d.trim() }));
            const vs = (custom.vows || []).map((v) => (v || '').trim()).filter(Boolean).slice(0, 3);
            if (rs.length) p.set('rs', JSON.stringify(rs));
            if (vs.length) p.set('vs', JSON.stringify(vs));
            if (ptheme !== 'midnight') p.set('theme', ptheme);
            if (music !== 'beats') p.set('music', music);
            if (music === 'custom' && musicUrl) {
                p.set('musicUrl', musicUrl);
                if (musicName) p.set('musicName', musicName);
            }
            if (rel) p.set('for', rel);
            if (mode) p.set('mode', mode);
            if (photoUrl) p.set('photo', photoUrl);
            if (photos.length) p.set('pics', JSON.stringify(photos.slice(0, 12)));
            if (key) p.set('key', key);
            return p;
        },
        [deck.id, effTo, effFrom, effAge, effLetter, custom, ptheme, music, musicUrl, musicName, rel, mode, photoUrl, photos]
    );

    const buildMagicLink = useCallback(
        (key) => {
            try {
                return `${window.location.origin}/premium?${buildStudioParams(key).toString()}`;
            } catch {
                return '';
            }
        },
        [buildStudioParams]
    );

    const magicLink = linkKey ? buildMagicLink(linkKey) : '';
    // Checkout snapshot: the built magic link (every current edit, no key).
    const getSnapshotUrl = useCallback(() => buildMagicLink(''), [buildMagicLink]);

    // ---- Mount: view event, ?fresh, the returning-payer banner ------------
    useEffect(() => {
        viewOnce('premium_view');
        let q;
        try {
            q = new URLSearchParams(window.location.search);
        } catch {
            return;
        }
        if (q.get('fresh')) {
            // A clean studio. Stored keys and the snapshot stay (links you
            // already paid for keep working; the banner just stays out of
            // the way for this visit).
            try {
                window.history.replaceState(null, '', '/premium');
            } catch { }
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setBannerDismissed(true);
            return;
        }
        if (q.get('key') || SNAP_PARAMS.some((k) => q.get(k))) return;
        try {
            const obj = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
            if (!obj || typeof obj !== 'object' || !obj.to) return;
            const clean = new URLSearchParams();
            for (const k of SNAP_PARAMS) {
                const v = obj[k];
                if (typeof v === 'string' && v) clean.set(k, v);
            }
            setBanner({ to: String(obj.to).slice(0, 40), href: `/premium?${clean.toString()}` });
        } catch { }
    }, []);

    // ---- Link key (?key=): verify for THIS recipient --------------------
    // A gift opens the universe; an edit link (&edit=1) opens the studio for
    // the same recipient. Either way the key is remembered only for that
    // name (see rememberReceivedKey). Offline, a key opens only if this
    // device has seen it verified before.
    const checkLinkKey = useCallback(async () => {
        if (!unlockKey) return;
        setKeyState('checking');
        const result = await checkKey(unlockKey, to);
        if (result === 'ok') {
            rememberReceivedKey(unlockKey, to);
            if (ownerEdit) {
                setVerifiedKey(unlockKey);
                setStoredHit({ key: unlockKey, okFor: normName(to), okName: to });
                // The studio URL never carries the key (a reload re-verifies
                // the remembered one for this name).
                try {
                    const q = new URLSearchParams(window.location.search);
                    q.delete('key');
                    q.delete('edit');
                    window.history.replaceState(null, '', `/premium?${q.toString()}`);
                } catch { }
            }
            setKeyState('ok');
        } else if (result === 'offline') {
            setKeyState(readStoredKeys().includes(unlockKey) ? 'offline' : 'unreachable');
        } else {
            setKeyState('bad');
        }
    }, [unlockKey, to, ownerEdit]);

    useEffect(() => {
        if (keyChecked.current || !unlockKey) return;
        keyChecked.current = true;
        checkLinkKey();
    }, [unlockKey, checkLinkKey]);

    // ---- Studio: re-verify up to 5 stored keys against the current name ----
    // A key the server could not check ('offline') is neither a yes nor a no:
    // the studio says so and offers a retry instead of the paywall.
    const runStoredCheck = useCallback(() => {
        const norm = normName(to);
        const keys = studioKeysFor(norm);
        if (!norm || !keys.length) return;
        setStudioCheck('checking');
        const started = Date.now();
        Promise.all(keys.map((k) => checkKey(k, to))).then((results) => {
            const idx = results.indexOf('ok');
            const wait = Math.max(0, CHECK_MIN_MS - (Date.now() - started));
            setTimeout(() => {
                setVerifiedKey(idx >= 0 ? keys[idx] : null);
                if (idx >= 0) setStoredHit({ key: keys[idx], okFor: norm, okName: to });
                setStudioCheck(idx < 0 && results.includes('offline') ? 'offline' : 'done');
            }, wait);
        });
    }, [to]);

    useEffect(() => {
        if (studioChecked.current || !storedCheckReady) return;
        studioChecked.current = true;
        const norm = normName(to);
        // A nameless studio (bare /premium) has nothing an unlock could be
        // bound to: it is always the free preview.
        if (!norm) return;
        try {
            const dev = sessionStorage.getItem(DEVICE_KEY) || '';
            const [kind, ...rest] = dev.split(':');
            if ((kind === 'no-receipt' || (kind === 'test' && TEST_RECEIPTS)) && rest.join(':') === norm) {
                // eslint-disable-next-line react-hooks/set-state-in-effect
                setDeviceReceipt(kind);
            }
        } catch { }
        runStoredCheck();
    }, [storedCheckReady, to, runStoredCheck]);

    // Back online: check the saved unlock again on its own.
    useEffect(() => {
        if (studioCheck !== 'offline') return undefined;
        const retry = () => runStoredCheck();
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [studioCheck, runStoredCheck]);

    // Live binding: when the giver renames the recipient, re-verify the
    // stored key for the new name (debounced) instead of trusting it blindly.
    useEffect(() => {
        if (!storedHit || sessionKey) return undefined;
        const norm = normName(effTo);
        if (norm === storedHit.okFor) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setVerifiedKey((v) => (v === storedHit.key ? v : storedHit.key));
            return undefined;
        }
        // A key this device only received opens its own recipient, never a
        // new name (and a nameless studio is never unlocked).
        if (!norm || isReceived(storedHit.key)) {
            setVerifiedKey(null);
            return undefined;
        }
        let cancelled = false;
        const t = setTimeout(async () => {
            const r = await checkKey(storedHit.key, effTo);
            if (cancelled) return;
            if (r === 'ok') setStoredHit({ ...storedHit, okFor: norm, okName: effTo });
            else setVerifiedKey(null);
        }, 700);
        return () => {
            cancelled = true;
            clearTimeout(t);
        };
        // verifiedKey is deliberately not a dependency: clearing it after a
        // failed check must not schedule the same check again.
    }, [effTo, storedHit, sessionKey]);

    useEffect(() => {
        if (!unlocked || giftKeyLive) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setBuyerEmail(loadBuyerContact().email || '');
    }, [unlocked, giftKeyLive]);

    // Remember the paid universe on this device (params only, never a key),
    // so a bare /premium can offer "Continue your universe".
    const snapString = linkKey && !giftKeyLive ? JSON.stringify(Object.fromEntries(buildStudioParams(''))) : '';
    // A bare /premium visit is nameless (never unlocked by a stored key), but
    // a stray unlock there must not overwrite the universe the giver saved
    // until they change something here.
    const [bareVisit] = useState(() => {
        try {
            const q = new URLSearchParams(window.location.search);
            return !q.get('key') && !SNAP_PARAMS.some((k) => q.get(k));
        } catch {
            return false;
        }
    });
    const firstSnap = useRef(null);
    useEffect(() => {
        if (!snapString) return;
        if (firstSnap.current === null) firstSnap.current = snapString;
        if (bareVisit && !sessionKey && snapString === firstSnap.current) return;
        try {
            localStorage.setItem(SNAP_KEY, snapString);
        } catch { }
    }, [snapString, bareVisit, sessionKey]);

    const scrollToId = useCallback((id) => {
        try {
            document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        } catch { }
    }, []);
    const scrollToPaywall = useCallback(() => scrollToId('prm-paywall'), [scrollToId]);
    const scrollToCustomize = useCallback(() => scrollToId('prm-customize'), [scrollToId]);

    const handleUnlocked = useCallback(
        ({ testMode, unlockKey: key, receiptKept = true, snapshotUrl = null, order = null } = {}) => {
            const norm = normName(effTo);
            const current = buildStudioParams('').toString();
            if (key) {
                rememberOwnedKey(key);
                // A recovered order (the tab died during the UPI switch, or the
                // recovery email) can land on a page without the giver's edits,
                // or with other names. Reopen the universe exactly as it was
                // paid for: the stored key re-verifies there for the bound name.
                const paidFor = snapshotQuery(snapshotUrl);
                if (paidFor && paidFor !== current) {
                    try {
                        window.location.replace(`/premium?${paidFor}`);
                        return;
                    } catch { }
                }
            }
            // The giver's own URL becomes the current studio URL (never a key),
            // so a reload keeps editing the same universe for the same name.
            try {
                window.history.replaceState({ unlocked: true }, '', `/premium?${current}`);
            } catch { }
            if (key) {
                setSessionKey(key);
                // The key is bound to the name at checkout. If this page shows
                // another name (and no snapshot could restore it), never hand
                // out a link that cannot open: the receipt email carries the
                // right one, and a human can resend it.
                checkKey(key, effTo).then((r) => {
                    if (r !== 'bad') return;
                    setSessionKey((k) => (k === key ? null : k));
                    setSessionUnlock({ kind: 'elsewhere' });
                });
            } else if (testMode) {
                setSessionUnlock({ kind: 'test' });
                try { sessionStorage.setItem(DEVICE_KEY, `test:${norm}`); } catch { }
            } else if (receiptKept === false) {
                // Real money moved but the receipt did not persist: unlocked
                // here, told straight, and given a human to message.
                setSessionUnlock({ kind: 'no-receipt' });
                try { sessionStorage.setItem(DEVICE_KEY, `no-receipt:${norm}`); } catch { }
                // The webhook may still mint the key: keep asking for it.
                if (order?.orderId && order?.pollToken) setLateOrder(order);
            } else {
                setSessionUnlock({ kind: 'test' });
            }
            // GiftReadyPanel takes the paywall's place and brings itself into
            // view (and focus) once it has mounted.
            setFreshUnlock(true);
        },
        [buildStudioParams, effTo]
    );

    // The key arrived after a session-only unlock (the receipt row failed to
    // save at verify time, then the webhook minted it): remember it as an owned
    // key so the link, the edit link and the next visit all work. Poll the
    // order status for about two minutes (the pending entry also stays in
    // localStorage for the next visit).
    const effToRef = useRef(effTo);
    useEffect(() => {
        effToRef.current = effTo;
    });
    useEffect(() => {
        if (!lateOrder) return undefined;
        const ctl = new AbortController();
        pollOrderStatus(lateOrder.orderId, { token: lateOrder.pollToken, maxAttempts: 40, intervalMs: 3000, signal: ctl.signal })
            .then((d) => {
                if (ctl.signal.aborted) return;
                setLateOrder(null);
                const key = d?.unlockKey;
                if (!key || !KEY_RE.test(key)) return;
                rememberOwnedKey(key);
                try {
                    localStorage.removeItem(PENDING_ORDER_KEY);
                    localStorage.setItem('bgen-paid-v1', '1');
                } catch { }
                checkKey(key, effToRef.current).then((r) => {
                    if (r === 'bad') return;
                    try { sessionStorage.removeItem(DEVICE_KEY); } catch { }
                    setSessionKey(key);
                    setSessionUnlock((u) => (u?.kind === 'no-receipt' ? null : u));
                    setDeviceReceipt((v) => (v === 'no-receipt' ? null : v));
                });
            })
            .catch(() => { });
        return () => ctl.abort();
    }, [lateOrder]);

    // Payer-only preview: the universe exactly as the recipient sees it. A
    // history entry makes the BACK button exit the preview, not the site.
    const previewAsRecipient = () => {
        try {
            window.history.pushState({ prmPreview: true }, '');
        } catch { }
        // The sealing moment plays once; coming back from the preview is calm.
        setFreshUnlock(false);
        setForceGift(true);
        // The button that was pressed is gone: focus lands on the seal, the
        // first thing the recipient would act on.
        setTimeout(() => {
            try {
                window.scrollTo({ top: 0, behavior: 'auto' });
                document.querySelector('.prm-seal[data-live]')?.focus({ preventScroll: true });
            } catch { }
        }, 40);
    };
    // Back from the preview: straight to the link panel, focus on its title.
    const backToReadyPanel = useCallback(() => {
        setTimeout(() => {
            try {
                document.getElementById('prm-magiclink')?.scrollIntoView({ behavior: 'auto', block: 'start' });
                document.getElementById('prm-ready-title')?.focus({ preventScroll: true });
            } catch { }
        }, 80);
    }, []);
    const exitPreview = () => {
        setForceGift(false);
        backToReadyPanel();
    };
    useEffect(() => {
        const onPopState = () => {
            setForceGift(false);
            backToReadyPanel();
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, [backToReadyPanel]);

    // "Add their name": the editor's names step, with the right field focused.
    const focusNames = useCallback(
        (which = 'to') => {
            scrollToId('prm-customize');
            setTimeout(() => {
                try {
                    document.getElementById(which === 'from' ? 'prm-from' : 'prm-to')?.focus({ preventScroll: true });
                    document.getElementById(which === 'from' ? 'prm-from' : 'prm-to')?.scrollIntoView({ behavior: 'auto', block: 'center' });
                } catch { }
            }, prefersReducedMotion() ? 0 : 450);
        },
        [scrollToId]
    );

    const changeMode = useCallback(
        (m) => {
            if (!m || m === mode) return;
            setMode(m);
            track('mode_switch');
        },
        [mode]
    );

    // Occasion links carry the ENTIRE studio state (reload-safe).
    const studioHref = useCallback(
        (occId) => {
            try {
                const p = buildStudioParams('');
                p.set('occasion', occId);
                return `/premium?${p.toString()}`;
            } catch {
                return `/premium?occasion=${occId}`;
            }
        },
        [buildStudioParams]
    );

    const readyState = sessionUnlock?.kind === 'no-receipt' || (!shareKey && deviceReceipt === 'no-receipt')
        ? 'no-receipt'
        : shareKey
            ? 'paid'
            : sessionUnlock?.kind === 'elsewhere'
                ? 'elsewhere'
                : 'test';

    const reasonsCount = (custom.reasons || []).filter((r) => (r.t || '').trim() || (r.d || '').trim()).length;
    const vowsCount = (custom.vows || []).filter((v) => (v || '').trim()).length;
    const dedication = instantQuote || effLetter;
    const keepsakeTheme = paletteFor(ptheme);
    const keepsakeProps = useMemo(
        () => ({ photoUrl: photoUrl || photos[0] || null, dedication, occasionLabel: deck.heroKicker, theme: keepsakeTheme }),
        [photoUrl, photos, dedication, deck.heroKicker, keepsakeTheme]
    );

    // A recipient whose link cannot open gets a calm dead end, never the
    // buyer's studio, a price or the paywall.
    if (giftProblem) {
        return (
            <main className="prm-main" data-ptheme={ptheme} suppressHydrationWarning>
                <GiftLinkProblem kind={giftProblem} from={from} onRetry={checkLinkKey} />
            </main>
        );
    }

    // The buyer's way back in from another device (same recipient only).
    const editLink = magicLink ? `${magicLink}&edit=1` : '';
    // The gate's one-line note (studio only): what this screen is, or the
    // saved universe to continue. A fixed-height row, so nothing shifts.
    const savedUniverse = banner && !bannerDismissed ? banner : null;
    const gateNote = giftMode
        ? null
        : {
            label: unlocked ? 'Your universe' : 'Free preview',
            // Paid: the link is the next step (it lives below the editor).
            action: unlocked ? 'Get your link' : named ? 'Edit' : 'Add their name',
            onAction: unlocked ? () => scrollToId('prm-magiclink') : () => focusNames(named && !effFrom ? 'from' : 'to'),
            saved: savedUniverse,
            onDismissSaved: () => setBannerDismissed(true),
        };

    return (
        <main className="prm-main" data-ptheme={ptheme} suppressHydrationWarning>
            <CursorGlow />

            {forceGift && studioUnlocked ? (
                <button
                    type="button"
                    onClick={() => {
                        try {
                            window.history.back();
                        } catch {
                            exitPreview();
                        }
                    }}
                    className="press fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-50 inline-flex min-h-[44px] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-velvet-line bg-velvet-2 px-5 text-[15px] font-semibold text-velvet-ink shadow-[0_18px_40px_-16px_rgba(0,0,0,0.9)]"
                >
                    <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
                    Back to your studio
                </button>
            ) : null}

            {!giftMode ? (
                <StudioBar
                    mode={mode}
                    onModeChange={changeMode}
                    occasionId={deck.id}
                    occasionHref={studioHref}
                    unlocked={unlocked}
                    checking={checking}
                    fromBuilder={fromBuilder}
                    onEdit={scrollToCustomize}
                    onShowLink={() => scrollToId('prm-magiclink')}
                />
            ) : null}

            {ownerEdit && (keyState === 'bad' || keyState === 'unreachable') ? (
                <div className="mx-auto mt-4 max-w-2xl px-4" role="alert">
                    <div className="rounded-2xl border border-danger/50 bg-velvet-2 p-4">
                        <p className="text-[15px] font-semibold text-velvet-ink">
                            {keyState === 'bad' ? 'That link did not unlock anything.' : 'We could not check your link.'}
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-velvet-muted">
                            {keyState === 'bad'
                                ? 'It may be mistyped, or it was made for someone else. The preview below is still free. Paid already? Message us your payment ID (details further down) and we will fix it.'
                                : 'Check your connection, then reload this page. The preview below is still free.'}
                        </p>
                    </div>
                </div>
            ) : null}

            <PremiumExperience
                key={giftMode ? 'gift' : 'studio'}
                to={giftKeyLive ? to || SAMPLE_TO : showTo}
                named={giftKeyLive ? !!to : named}
                from={giftKeyLive ? from : effFrom}
                message={message}
                letter={effLetter}
                age={effAge}
                deck={deck}
                custom={custom}
                tone={tone}
                unlocked={unlocked}
                giftMode={giftMode}
                trackGiftOpen={giftKeyLive}
                photoUrl={photoUrl}
                photos={photos}
                mode={mode}
                ptheme={ptheme}
                rel={rel}
                customDedication={dedication}
                cinemaOpen={cinemaPlayerOpen}
                onCinemaToggle={setCinemaPlayerOpen}
                onUnlockRequest={scrollToPaywall}
                onEditRequest={scrollToCustomize}
                unlockLabel={unlockLabel}
                gateNote={gateNote}
                audioSlot={<AudioPlayer track={music} src={getTrackSrc(music, musicUrl) || '/happy-birthday.mp3'} customName={music === 'custom' ? musicName : null} />}
            />

            {!giftMode ? (
                <CustomizePanel
                    deck={deck}
                    to={effTo}
                    value={custom}
                    onChange={setCustom}
                    ptheme={ptheme}
                    onPThemeChange={setPtheme}
                    music={music}
                    onMusicChange={setMusic}
                    musicUrl={musicUrl}
                    musicName={musicName}
                    onCustomMusicChange={(item) => {
                        setMusicUrl(item ? item.url : '');
                        setMusicName(item ? item.name : '');
                    }}
                    rel={rel}
                    onRelChange={setRel}
                    toName={toName}
                    fromName={fromName}
                    ageInput={ageInput}
                    onToChange={setToName}
                    onFromChange={setFromName}
                    onAgeChange={setAgeInput}
                    showContinue={!unlocked}
                    onContinue={scrollToPaywall}
                    mode={mode}
                    onModeChange={changeMode}
                    photoUrl={photoUrl}
                    onPhotoChange={setPhotoUrl}
                    photos={photos}
                    onPhotosChange={setPhotos}
                    instantQuote={instantQuote}
                    onInstantQuoteChange={setInstantQuote}
                    onWatchCinema={() => setCinemaPlayerOpen(true)}
                    namesNudge={namesNudge === 'to' && named ? null : namesNudge === 'from' && effFrom ? null : namesNudge}
                    lockTo={!!sessionKey || (!!sessionUnlock && sessionUnlock.kind !== 'elsewhere') || !!deviceReceipt}
                />
            ) : null}

            {!giftMode && !unlocked && storedHit && !verifiedKey ? (
                <p className="mx-auto mt-10 max-w-xl px-5 text-center text-[15px] leading-relaxed text-velvet-muted" role="status">
                    {`Your saved unlock is made for ${storedHit.okName}. Change the name back to use it, or unlock this one.`}
                </p>
            ) : null}

            {/* One slot below the editor: the paywall, or (once unlocked) the
                gift-ready panel in its place. Nothing is ever inserted above
                the fold after an async check. */}
            {!giftMode ? (
                unlocked ? (
                    <div className="pb-4 pt-10 sm:pt-14">
                        <GiftReadyPanel
                            to={effTo}
                            from={effFrom}
                            link={magicLink}
                            editLink={editLink}
                            pending={bindingPending}
                            state={readyState}
                            fresh={freshUnlock}
                            buyerEmail={buyerEmail}
                            keepsake={keepsakeProps}
                            onPreview={previewAsRecipient}
                        />
                    </div>
                ) : studioCheck === 'offline' && !checking ? (
                    <section id="prm-paywall" className="px-5 py-20 sm:px-8" aria-labelledby="prm-offline-title">
                        <div className="room-velvet mx-auto max-w-xl rounded-card p-6 text-center sm:p-8">
                            <h2 id="prm-offline-title" className="font-display text-[1.5rem] font-semibold leading-tight text-velvet-ink">
                                We could not check your unlock right now
                            </h2>
                            <p className="mx-auto mt-3 max-w-sm text-[15px] leading-relaxed text-velvet-muted" role="status">
                                {`This phone has a saved unlock for ${effTo || 'this universe'}, but our server did not answer. Please don't pay again: try again in a moment.`}
                            </p>
                            <div className="mx-auto mt-6 max-w-xs">
                                <Button variant="velvet" size="lg" fullWidth onClick={runStoredCheck} leading={<RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />}>
                                    Try again
                                </Button>
                            </div>
                        </div>
                    </section>
                ) : checking ? (
                    <section id="prm-paywall" className="px-5 py-20 sm:px-8" aria-busy="true">
                        <div className="room-velvet skeleton-sheen mx-auto max-w-5xl space-y-4 rounded-card p-6">
                            <p className="text-[15px] font-medium text-velvet-ink" role="status">Checking your unlock…</p>
                            <Skeleton className="h-10 w-2/3 rounded-xl" />
                            <Skeleton className="h-40 w-full rounded-2xl" />
                            <Skeleton className="h-14 w-full rounded-full" />
                        </div>
                    </section>
                ) : (
                    <Paywall
                        onUnlocked={handleUnlocked}
                        onNeedNames={(which) => {
                            setNamesNudge(which);
                            focusNames(which);
                        }}
                        recipientName={effTo}
                        sampleName={SAMPLE_TO}
                        fromName={effFrom}
                        getSnapshotUrl={getSnapshotUrl}
                        letterWritten={!!effLetter}
                        reasonsCount={reasonsCount}
                        vowsCount={vowsCount}
                        photosCount={photos.length}
                        photoUrl={photoUrl || photos[0] || null}
                        dedication={dedication}
                        occasionLabel={deck.heroKicker}
                        keepsakeTheme={keepsakeTheme}
                    />
                )
            ) : null}

            {!giftMode && !unlocked ? (
                <div className="mx-auto max-w-xl px-5 pb-6 sm:px-8">
                    <SupportCard />
                </div>
            ) : null}

            {/* Giver-facing closer (recipients never see the sales pitch). */}
            {!giftMode ? (
                <section className="relative px-5 pb-28 pt-10 sm:px-8" aria-labelledby="prm-how-title">
                    <div className="mx-auto max-w-3xl">
                        <div className="prm-divider mb-14" aria-hidden="true" />
                        <div className="grid gap-8 md:grid-cols-[0.8fr_1.2fr] md:gap-12">
                            <div>
                                <p className="eyebrow-velvet">How it works</p>
                                <h2 id="prm-how-title" className="mt-3 font-display text-display-m text-velvet-ink">
                                    A text is forgotten in an hour. This is not.
                                </h2>
                            </div>
                            <ol className="space-y-6">
                                {[
                                    { t: 'Preview it like they will', d: 'Break the seal above. Feel the first ten seconds exactly as they will.' },
                                    { t: 'Make it theirs, then unlock', d: `Names, your words, photos, the look and the sound. ${price('universe').label} once, no account.` },
                                    { t: 'Send one private link', d: 'It opens the whole universe on any phone, and we set no expiry date on it. Then wait for their reply.' },
                                ].map((s, i) => (
                                    <li key={s.t} className="flex gap-4">
                                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-velvet-line font-display text-sm font-semibold tabular-nums text-gold-300" aria-hidden="true">
                                            {i + 1}
                                        </span>
                                        <div>
                                            <h3 className="text-[17px] font-semibold text-velvet-ink">{s.t}</h3>
                                            <p className="mt-1 text-[15px] leading-relaxed text-velvet-muted">{s.d}</p>
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    </div>
                </section>
            ) : null}
        </main>
    );
}
