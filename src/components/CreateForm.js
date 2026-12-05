'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
    ArrowLeft, ArrowRight, Cake, Camera, ChevronDown, Crown, Gift, Heart, Laugh, Link2, Lock, Mic, MoonStar,
    Music2, PackageOpen, Palette, Quote, Scissors, Sparkles, Stars, Undo2, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getAttributionSource } from '@/lib/attribution';
import { track } from '@/lib/track';
import { haptic, stepVariants } from '@/lib/motion';
import { FREE_PHOTO_LIMIT, MAX_PHOTOS, PICKER_THEMES, isFreeLook } from '@/lib/entitlements';
import { COUNTS, PREMIERE_ENABLED } from '@/lib/pricing';
import { OCCASION_CARDS_ENABLED, SONGS_LIVE } from '@/lib/features';
import { CARD_OCCASIONS, OCCASIONS, nextOccurrence } from '@/lib/occasions';
import { CARD_SOURCE_RE } from '@/lib/sources';
import { getHubPrefill } from '@/lib/hubPrefill';
import { parsePlace, placeSnapshot } from '@/lib/places';
import { cleanBornDraft, toBornPayload } from '@/lib/birthData';
import { toPhotoEntries } from '@/lib/memoryLane';
import {
    consumePrefill, getPlanIntent, markCreateStarted, PREFILL_EVENT, readPrefill, scrollToCreate, setPlanIntent,
} from '@/lib/prefill';
import { runPool, uploadFile } from '@/lib/upload';
import { ALL_TRACKS, getTrackName, stopAllAudioPreviews } from '@/lib/music';
import PhotoUploader from './PhotoUploader';
import StickyActionBar from './ui/StickyActionBar';
import FlameSpinner from './ui/FlameSpinner';
import { toast } from './ui/toast';
import { Price } from './ui/Price';
import RelationshipPicker, { RELATIONSHIPS } from './create/RelationshipPicker';
import ThemeCarousel, { freeThemeFor, isVipTheme, normalizeTheme, radioArrowKeys, themeName } from './create/ThemeCarousel';
import MusicRail, { isVipTrack } from './create/MusicRail';
import EditionPicker, { OPENINGS, offeredEdition, openingPlan } from './create/EditionPicker';
import PremiereExtras, { formatBirthday, isFutureBirthday } from './create/PremiereExtras';
import VipExplainerSheet from './create/VipExplainerSheet';
import WrapOverlay from './create/WrapOverlay';
import { StepRibbon, STEP_TITLES } from './create/StepStrip';
import useUndoStack from './create/useUndoStack';
import { DRAFT_KEY, EMPTY_FORM, SONG_INTENT_KEY } from './create/formState';

const WishInspirationModal = dynamic(() => import('./WishInspirationModal'), { ssr: false });
const OpeningPreview = dynamic(() => import('./create/OpeningPreview'), { ssr: false });
// Only rendered from the second photo on, so the lane's editor stays out of the create bundle until then.
const PhotoYearsRow = dynamic(() => import('./scenes/lane/PhotoYearsRow'), { ssr: false });

// Older drafts are dropped: by then the birthday has usually passed, and an
// old message must never ride along on a card for someone else.
const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MESSAGE_MAX = 2000;
const MESSAGE_COUNTER_FROM = 1500;
const AGE_CHIPS = [18, 21, 25, 30, 40, 50];
const NAME_ERROR = 'Please add their name. It makes the whole surprise personal.';

const STEP_CTA = { 1: 'Continue · Words & look', 2: 'Continue · Photos' };
const STEP_SUB = {
    1: 'Their name makes the whole surprise personal.',
    2: 'Say it your way, then pick how it looks and sounds.',
};

const FUNNY_LINES = [
    'P.S. Your candles cost more than your cake this year. Blow them out with pride! 🎂',
    'P.S. You\'re not getting older, you\'re just leveling up with extra cake! 🎮🎂',
    'P.S. I\'d sing for you, but let\'s spare the neighbours. Have the loudest day! 🔊🎉',
    'P.S. Cake calories don\'t count on birthdays. Science(ish). Enjoy! 🍰',
];

const PLAN_PARAMS = ['vip', 'premiere', 'group'];

const inputCls = 'h-[52px] w-full rounded-xl border bg-surface px-4 text-base text-ink placeholder:text-subtle transition-[border-color,box-shadow] duration-160 focus:outline-none focus:ring-4';
const inputOk = 'border-line-strong focus:border-brand-600 focus:ring-brand-600/15';
const inputBad = 'border-danger focus:border-danger focus:ring-danger/15';
const labelCls = 'block text-[15px] font-semibold leading-6 text-ink';
const optionalCls = 'font-normal text-muted';
const primaryCta = 'press inline-flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-brand-600 px-5 text-base font-semibold text-white fine:hover:bg-brand-700 fine:hover:shadow-glow-flame disabled:cursor-not-allowed';

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const GREETINGS = [
    { value: '', label: 'English', lang: 'en' },
    { value: 'hi', label: 'हिंदी', lang: 'hi' },
];
// The occasion chip's choices after Birthday: A to Z.
const OCCASION_OPTIONS = Object.values(OCCASIONS).sort((a, b) => a.name.localeCompare(b.name));
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** An occasion id the card may use, or null (a birthday). Occasion cards are behind a flag. */
function cleanOccasion(value) {
    return OCCASION_CARDS_ENABLED && typeof value === 'string' && value !== 'birthday' && CARD_OCCASIONS.includes(value) ? value : null;
}

/** The next date an occasion falls on, when the card has no date yet and it fits the date field; '' otherwise. */
function occasionDateFor(occasion, currentDate, { minDate, maxDate }) {
    if (!occasion || currentDate) return '';
    const next = nextOccurrence(occasion);
    return next && next.date >= minDate && next.date <= maxDate ? next.date : '';
}

/** "Years together" asks for the age of an anniversary; other occasions have no age. */
function agePrompt(occasion) {
    if (!occasion) return { show: true, label: 'Turning', placeholder: 'e.g. 21', chips: true };
    if (occasion === 'anniversary') return { show: true, label: 'Years together', placeholder: 'e.g. 5', chips: false };
    return { show: false, label: '', placeholder: '', chips: false };
}

/** The date field's label: only a birthday is "Their birthday". */
function dateLabel(occasion) {
    if (!occasion) return 'Their birthday';
    return occasion === 'anniversary' ? 'Anniversary date' : 'The date';
}

/** The song studio is next once this card exists: the "Their own song" tile's flag, or ?song=1. */
function wantsSong() {
    if (!SONGS_LIVE || typeof window === 'undefined') return false;
    try {
        if (new URLSearchParams(window.location.search).get('song') === '1') return true;
        const flag = window.sessionStorage.getItem(SONG_INTENT_KEY);
        return !!flag && flag !== '0' && flag !== 'false';
    } catch {
        return false;
    }
}

/** Remember the plan an opening needs for the post-create sheet; never lowers an existing intent. */
function noteOpeningIntent(plan) {
    if (plan !== 'vip' && plan !== 'premiere') return;
    const current = getPlanIntent();
    if (current === 'premiere' || current === 'group' || (current === 'vip' && plan === 'vip')) return;
    setPlanIntent(plan);
}

/** Lower-case the first letter of a sentence we prefix, unless it is "I", an acronym or a name. */
function lowerLead(text, name) {
    const first = (text.match(/^\S+/) || [''])[0];
    if (!first) return text;
    if (/^I(\b|['’])/.test(first)) return text;
    if (first.length > 1 && /[A-Z]/.test(first[1])) return text;
    if (name && first.replace(/[^\p{L}\p{N}'’-]/gu, '').toLowerCase() === name.split(/\s+/)[0].toLowerCase()) return text;
    return text.charAt(0).toLowerCase() + text.slice(1);
}

// "Warmer" is idempotent: its own opener counts as warm, so a second tap
// never stacks another "from the bottom of my heart".
const WARM_RE = /love|dear|special|grateful|thank|bottom of my heart/i;

function applyTone(message, tone, name) {
    const base = (message || '').trim();
    if (tone === 'warmer') {
        if (!base) return `${name ? `${name}, you` : 'You'} mean more to me than words can say. Today is all about celebrating your kindness, your laughter, and everything that makes you you. I hope this year wraps you in as much love as you give away every day. 💜`;
        let out = base;
        if (!WARM_RE.test(out)) {
            // Already opens with their name ("Riya, happy birthday…"): keep it
            // once, in front, instead of "Riya, from…, riya, happy…".
            const lead = name ? new RegExp(`^${escapeRe(name)}(?![\\p{L}\\p{N}])\\s*[,!.:—-]?\\s*`, 'iu') : null;
            const body = lead && lead.test(out) ? out.replace(lead, '') : out;
            out = `${name ? `${name}, ` : ''}from the bottom of my heart, ${lowerLead(body || out, name)}`;
        }
        if (!/💜|❤️|😘|🤗/.test(out)) out += ' 💜';
        return out;
    }
    if (tone === 'funnier') {
        if (!base) return 'Happy Birthday, legend! May your day have extra cake, zero awkward singing, and candles you can actually blow out in one go. 🎂';
        const line = FUNNY_LINES[base.length % FUNNY_LINES.length];
        return base.includes('P.S.') ? base : `${base} ${line}`;
    }
    // shorter
    if (!base) return base;
    const first = base.split(/(?<=[.!?])\s+/)[0] || base;
    if (first.length <= 160) return first;
    return first.split(' ').slice(0, 26).join(' ') + '…';
}

const TONE_MSG = { warmer: 'Made it warmer', funnier: 'Added some giggles', shorter: 'Trimmed it short' };
// Shown (muted, no Undo) when a tone tap would change nothing.
const TONE_SAME = { warmer: 'It’s already warm', funnier: 'It already has a giggle', shorter: 'It’s already short and sweet' };

const STEP_VARIANTS = {
    initial: (dir) => stepVariants(dir).initial,
    animate: (dir) => stepVariants(dir).animate,
    exit: (dir) => stepVariants(dir).exit,
};

function formatDateInputValue(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function dateBounds() {
    const now = new Date();
    return {
        minDate: formatDateInputValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30)),
        maxDate: formatDateInputValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 365)),
    };
}

/** Once per browser session (view-type guard key from contracts §16). */
function trackOnce(event) {
    try {
        const key = `bgen-viewonce:${event}`;
        if (window.sessionStorage.getItem(key)) return;
        window.sessionStorage.setItem(key, '1');
    } catch { }
    track(event);
}

/**
 * Pure read of the autosaved draft (birthdaygen-draft-v1). Skipped when the
 * visit carries a ?wish or ?remix hand-off, which always wins, and dropped
 * once it is older than DRAFT_MAX_AGE_MS. Photos can never be restored (they
 * only live in memory until Generate), so the draft records how many there were.
 * → null | { fields, step, photosCount }
 */
export function loadDraft() {
    if (typeof window === 'undefined') return null;
    try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.get('wish') || sp.get('remix')) return null;
        const raw = window.localStorage.getItem(DRAFT_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (!d || typeof d !== 'object' || !(d.recipientName || d.message)) return null;
        const savedAt = Number(d.savedAt) || 0;
        if (savedAt && Date.now() - savedAt > DRAFT_MAX_AGE_MS) {
            window.localStorage.removeItem(DRAFT_KEY);
            return null;
        }
        const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
        const age = Number.parseInt(d.age, 10);
        const fields = {
            recipientName: str(d.recipientName, 80),
            relationship: RELATIONSHIPS.includes(d.relationship) ? d.relationship : '',
            birthdayDate: /^\d{4}-\d{2}-\d{2}$/.test(d.birthdayDate || '') ? d.birthdayDate : '',
            age: Number.isFinite(age) && age >= 1 && age <= 120 ? age : '',
            senderName: str(d.senderName, 80),
            message: str(d.message, MESSAGE_MAX),
            theme: normalizeTheme(d.theme),
            music: ALL_TRACKS.some((t) => t.id === d.music) ? d.music : 'classic',
            secretGift: str(d.secretGift, 140),
            revealAtMidnight: d.revealAtMidnight === true,
            born: cleanBornDraft(d.born),
            edition: offeredEdition(d.edition),
            occasion: cleanOccasion(d.occasion),
            cardLang: OCCASION_CARDS_ENABLED && d.cardLang === 'hi' ? 'hi' : null,
        };
        // Cities belong to the Paper plane only, and are never trusted from storage as they are.
        if (fields.edition === 'plane') {
            fields.fromPlace = parsePlace(d.fromPlace);
            fields.toPlace = parsePlace(d.toPlace);
        }
        if (typeof d.source === 'string' && CARD_SOURCE_RE.test(d.source)) fields.source = d.source;
        const step = [1, 2, 3].includes(d.savedStep) ? d.savedStep : 1;
        const legacyPhotos = Array.isArray(d.photos) ? d.photos.length : 0;
        const photosCount = Math.max(0, Number(d.photosCount) || 0, legacyPhotos);
        return { fields, step, photosCount };
    } catch {
        return null;
    }
}

function draftOf(formData, step) {
    return {
        recipientName: formData.recipientName || '',
        relationship: formData.relationship || '',
        birthdayDate: formData.birthdayDate || '',
        age: formData.age || '',
        senderName: formData.senderName || '',
        message: formData.message || '',
        theme: formData.theme,
        music: formData.music,
        source: formData.source || undefined,
        secretGift: formData.secretGift || '',
        revealAtMidnight: !!formData.revealAtMidnight,
        born: formData.born || null,
        edition: formData.edition || 'classic',
        fromPlace: formData.edition === 'plane' && formData.fromPlace ? placeSnapshot(formData.fromPlace) : null,
        toPlace: formData.edition === 'plane' && formData.toPlace ? placeSnapshot(formData.toPlace) : null,
        occasion: formData.occasion || null,
        cardLang: formData.cardLang || null,
        photosCount: (formData.photos || []).length,
        savedStep: step,
        savedAt: Date.now(),
    };
}

function Notice({ children, action = null, onDismiss }) {
    return (
        <div className="flex items-start gap-3 rounded-2xl border border-brand-200 bg-brand-50 py-2 pl-4 pr-1 text-ink">
            <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" className="mt-[11px] shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1 py-2">
                <p className="text-[15px] leading-relaxed">{children}</p>
                {action}
            </div>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss notice"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted fine:hover:bg-brand-100 fine:hover:text-ink"
            >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
        </div>
    );
}

/**
 * Generate: arms ~800ms after step 3 opens and shows it by filling 60% → 100%.
 * While photos are still being prepared on the device (`preparing`), it waits
 * for them: a card created mid-batch would silently miss the rest.
 */
function GenerateButton({ busy, preparing = null, onArmedClick }) {
    const reduce = useReducedMotion();
    const shownAt = useRef(0);
    useEffect(() => {
        shownAt.current = Date.now();
    }, []);
    return (
        <motion.div
            className="flex min-w-0 flex-1"
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            transition={reduce ? { duration: 0, delay: 0.8 } : { duration: 0.8, ease: 'linear' }}
        >
            <button
                id="generate-btn"
                type="submit"
                disabled={busy || !!preparing}
                aria-busy={busy || !!preparing || undefined}
                onClick={(event) => {
                    // The bar's Continue sat exactly here: a double-tap on Continue
                    // must not land its second tap on Generate.
                    if (Date.now() - shownAt.current < 800) {
                        event.preventDefault();
                        return;
                    }
                    onArmedClick();
                }}
                className={primaryCta}
            >
                {preparing ? (
                    <>
                        <FlameSpinner size={18} className="!text-white" />
                        <span className="truncate">Finishing photo {Math.min(preparing.done + 1, preparing.total)} of {preparing.total}…</span>
                    </>
                ) : (
                    <>
                        <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" className="hidden shrink-0 min-[380px]:block" />
                        <span className="truncate">Generate Free Birthday Page</span>
                    </>
                )}
            </button>
        </motion.div>
    );
}

function Tag({ kind }) {
    const styles = {
        free: 'border-line bg-paper-2 text-muted',
        vip: 'border-gold-600/40 bg-gold-soft text-gold-800',
        premiere: 'border-gold-600/40 bg-gold-soft text-gold-800',
    };
    const label = { free: 'Free', vip: 'VIP', premiere: 'Premiere' }[kind];
    return (
        <span className={cn('inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-semibold leading-4', styles[kind])}>
            {label}
        </span>
    );
}

function GetsRow({ icon: Icon, kind, children }) {
    return (
        <li className="flex items-center gap-3 py-3">
            <Icon size={18} strokeWidth={1.75} aria-hidden="true" className={cn('shrink-0', kind === 'free' ? 'text-muted' : 'text-gold-600')} />
            <span className="min-w-0 flex-1 text-[15px] leading-snug text-ink">{children}</span>
            <Tag kind={kind} />
        </li>
    );
}

export default function CreateForm({ formData, setFormData, step, direction = 1, goToStep, restoredPhotos = 0, restoredFor = '' }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const reduce = useReducedMotion();
    const undo = useUndoStack(5);

    const [nameError, setNameError] = useState('');
    const [dateError, setDateError] = useState('');
    const [toneMsg, setToneMsg] = useState({ text: '', muted: false });
    const [notice, setNotice] = useState(null);
    // "Welcome back" banner for a restored draft, with "Start a new card".
    const [restoreNotice, setRestoreNotice] = useState(() => (restoredFor ? { name: restoredFor.trim() } : null));
    // Photos still being prepared on the device ({ done, total } | null).
    const [photoJob, setPhotoJob] = useState(null);
    // A history id for this mount: popstate only acts on entries it pushed.
    const [flowId] = useState(() => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`);
    const [inspirationOpen, setInspirationOpen] = useState(false);
    const [wishMounted, setWishMounted] = useState(false);
    const [vipSheetOpen, setVipSheetOpen] = useState(false);
    const [sheenId, setSheenId] = useState(null);
    const [extrasOpen, setExtrasOpen] = useState(() => getPlanIntent() === 'premiere' || searchParams.get('plan') === 'premiere');
    const [wrap, setWrap] = useState({ open: false, phase: 'ribbon', uploaded: 0, total: 0, error: null });
    const [{ minDate, maxDate }] = useState(dateBounds);
    // The opening being played full screen ('classic' | 'popup' | ... | null).
    const [openingPlay, setOpeningPlay] = useState(null);
    // The song studio is next (the "Their own song" tile, or ?song=1).
    const [songNext, setSongNext] = useState(false);

    const topRef = useRef(null);
    const messageRef = useRef(null);
    const startedRef = useRef(false);
    const completedStepsRef = useRef(new Set());
    const photoCapTrackedRef = useRef(false);
    const step3ViewedRef = useRef(false);
    const appliedParamsRef = useRef(null);
    const restoredToastRef = useRef(false);
    const submittingRef = useRef(false);
    const armedSubmit = useRef(false);
    const toneTimer = useRef(null);
    const wishTextRef = useRef('');
    const prevStepRef = useRef(null);
    // The voice note's uploaded URL, kept across Try again so it is sent once.
    const voiceUploadRef = useRef({ blob: null, url: null });
    // Which marketing surface handed this card to the generator (hero, tryon,
    // pricing, showcase, remix, hub, sticky). Analytics label only: the card's
    // own `source` column accepts just wishes/ages/utm/ref values, so this
    // never goes into the create request.
    const entryRef = useRef('');
    // Latest committed values for async paths (prefill events, Generate
    // waiting on a voice note or photos, popstate).
    const latestRef = useRef({ formData, step });
    useEffect(() => {
        latestRef.current = { formData, step };
    });
    // Where focus goes once the next step has entered: the step title, or a
    // field id (a validation jump). Never on the lazy first mount.
    const pendingFocusRef = useRef(null);
    const headingRef = useRef(null);
    // Browser history: entries this mount pushed above the base entry.
    const depthRef = useRef(0);
    const pendingJumpRef = useRef(null);
    const startOverRef = useRef(null);

    const photos = useMemo(() => formData.photos || [], [formData.photos]);
    const name = (formData.recipientName || '').trim();

    // ── Funnel instrumentation ────────────────────────────────────────────
    const markStarted = useCallback(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        track('create_start');
        markCreateStarted();
    }, []);

    const markStep = (n) => {
        if (completedStepsRef.current.has(n)) return;
        completedStepsRef.current.add(n);
        track(`create_step_${n}`);
    };

    const set = useCallback((patch) => {
        markStarted();
        setFormData((prev) => ({ ...prev, ...patch }));
    }, [markStarted, setFormData]);

    const scrollToFormTop = useCallback(() => {
        const el = topRef.current;
        if (!el) return;
        const top = el.getBoundingClientRect().top;
        if (top >= 112 && top < window.innerHeight * 0.5) return;
        el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }, [reduce]);

    // ── Voice note in progress ───────────────────────────────────────────
    // A take only reaches formData when its recording stops; unmounting the
    // recorder mid-take (Generate, Back, collapsing the extras) would drop
    // it. Stop it through its own Stop button and wait for the take to land.
    const settleVoice = useCallback(async () => {
        if (typeof document === 'undefined') return true;
        const live = document.querySelector('[data-create-flow] [data-voice-recorder="recording"]');
        if (!live) return true;
        const stop = live.querySelector('button[aria-label="Stop recording"]');
        // A re-record keeps the previous take in the form until the new one
        // lands, so wait for a different value, not just any value.
        const before = latestRef.current.formData.voice || null;
        try { stop?.click(); } catch { }
        for (let i = 0; i < 60; i++) {
            await new Promise((resolve) => { setTimeout(resolve, 50); });
            const voice = latestRef.current.formData.voice;
            if (voice?.blob && voice !== before) return true;
            if (!document.querySelector('[data-create-flow] [data-voice-recorder="recording"]') && i > 10) break;
        }
        return !!latestRef.current.formData.voice?.blob;
    }, []);

    // ── Browser history: one entry per forward step ──────────────────────
    // Continue pushes an entry, so a phone's back gesture steps back through
    // the flow instead of leaving the page (and dropping photos). Entries
    // carry { bgenStep, bgenFlow, bgenDepth } and keep Next's own router
    // state. Invariant: the entry at depth d shows step (base step + d).
    const writeHistory = useCallback((kind, stepValue) => {
        try {
            const cur = window.history.state;
            const data = { ...(cur && typeof cur === 'object' ? cur : {}), bgenStep: stepValue, bgenFlow: flowId, bgenDepth: depthRef.current };
            if (kind === 'push') window.history.pushState(data, '');
            else window.history.replaceState(data, '');
        } catch { }
    }, [flowId]);

    const navigateStep = useCallback((target) => {
        const current = latestRef.current.step;
        if (target === current) return;
        // They are working in the restored card now: the banner has done its job.
        setRestoreNotice(null);
        let owned = false;
        try { owned = window.history.state?.bgenFlow === flowId && window.history.state?.bgenStep === current; } catch { }
        if (target > current) {
            if (!owned) {
                depthRef.current = 0;
                writeHistory('replace', current);
            }
            goToStep(target);
            depthRef.current += 1;
            writeHistory('push', target);
            return;
        }
        const back = current - target;
        if (owned && depthRef.current >= back) {
            // popstate applies the step.
            window.history.go(-back);
            return;
        }
        if (owned && depthRef.current > 0) {
            pendingJumpRef.current = target;
            window.history.go(-depthRef.current);
            return;
        }
        goToStep(target);
        writeHistory('replace', target);
    }, [flowId, goToStep, writeHistory]);

    useEffect(() => {
        const onPop = async (event) => {
            const s = event.state;
            if (!s || s.bgenFlow !== flowId) return;
            depthRef.current = Number(s.bgenDepth) || 0;
            let target = [1, 2, 3].includes(s.bgenStep) ? s.bgenStep : 1;
            if (pendingJumpRef.current != null) {
                target = pendingJumpRef.current;
                pendingJumpRef.current = null;
                writeHistory('replace', target);
            }
            if (submittingRef.current || target === latestRef.current.step) return;
            await settleVoice();
            goToStep(target);
            scrollToFormTop();
        };
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, [flowId, goToStep, writeHistory, settleVoice, scrollToFormTop]);

    // ── Start a new card (restored draft, or a hero name for someone else) ─
    const { clear: clearUndo } = undo;
    const startNewCard = useCallback(({ keep = {}, title, description }) => {
        const snapshot = { formData: latestRef.current.formData, step: latestRef.current.step };
        startOverRef.current = snapshot;
        setFormData({ ...EMPTY_FORM, ...keep });
        try { window.localStorage.removeItem(DRAFT_KEY); } catch { }
        clearUndo();
        wishTextRef.current = '';
        voiceUploadRef.current = { blob: null, url: null };
        setRestoreNotice(null);
        setNameError('');
        setDateError('');
        if (snapshot.step !== 1) {
            pendingFocusRef.current = 'recipientName';
            navigateStep(1);
        } else {
            setTimeout(() => {
                const field = document.getElementById('recipientName');
                try { field?.focus({ preventScroll: true }); } catch { field?.focus(); }
            }, 60);
        }
        toast({
            title,
            description,
            durationMs: 9000,
            action: {
                label: 'Undo',
                onClick: () => {
                    const prev = startOverRef.current;
                    if (!prev) return;
                    startOverRef.current = null;
                    setFormData(prev.formData);
                    if (prev.step !== latestRef.current.step) {
                        goToStep(prev.step);
                        writeHistory('replace', prev.step);
                    }
                },
            },
        });
    }, [clearUndo, goToStep, navigateStep, setFormData, writeHistory]);

    // ── Prefill hand-off (hero, try-on, pricing, remix…) ─────────────────
    // `extra` holds deep-link values applied in the same pass (kept when the
    // prefill starts a new card).
    const applyPrefill = useCallback((p, extra = {}) => {
        if (!p || typeof p !== 'object') return false;
        if (typeof p.source === 'string' && p.source) entryRef.current = p.source;
        const prev = latestRef.current.formData;
        const incoming = typeof p.recipientName === 'string' ? p.recipientName.trim().slice(0, 80) : '';
        const current = (prev.recipientName || '').trim();
        const differentPerson = !!incoming && !!current && incoming.toLowerCase() !== current.toLowerCase();
        const patch = {};
        if ((p.source === 'remix' || p.source === 'reply') && typeof p.senderName === 'string' && p.senderName.trim()) patch.senderName = p.senderName.trim().slice(0, 80);
        if (RELATIONSHIPS.includes(p.relationship)) patch.relationship = p.relationship;
        const occasion = cleanOccasion(p.occasion);
        if (occasion) patch.occasion = occasion;
        if (OCCASION_CARDS_ENABLED && p.cardLang === 'hi') patch.cardLang = 'hi';
        if (PICKER_THEMES.includes(p.theme)) patch.theme = p.theme;
        const age = Number.isInteger(p.age) && p.age >= 1 && p.age <= 120 ? p.age : null;
        if (age) patch.age = age;
        const date = typeof p.date === 'string' && ISO_DATE_RE.test(p.date) && p.date >= minDate && p.date <= maxDate ? p.date : '';
        if (date) patch.birthdayDate = date;
        else if (occasion) {
            const auto = occasionDateFor(occasion, differentPerson ? '' : prev.birthdayDate, { minDate, maxDate });
            if (auto) patch.birthdayDate = auto;
        }
        if (differentPerson) {
            // A different person: never hand them the old card's message,
            // date and secret gift. Start fresh, with Undo.
            startNewCard({
                keep: { ...extra, ...patch, recipientName: incoming },
                title: `New card for ${incoming}`,
                description: `Your card for ${current} is set aside.`,
            });
        } else {
            if (incoming && !current) patch.recipientName = incoming;
            if (Object.keys(patch).length) setFormData((f) => ({ ...f, ...patch }));
        }
        if (PLAN_PARAMS.includes(p.plan)) {
            setPlanIntent(p.plan);
            if (p.plan === 'premiere') setExtrasOpen(true);
        }
        if (p.source === 'remix') {
            const who = typeof p.senderName === 'string' ? p.senderName.trim() : '';
            setNotice({ kind: 'remix', text: who ? `Your turn, ${who}. Who’s next?` : 'Your turn. Who’s next?' });
        }
        if (p.source === 'reply') {
            // From a card they just received: the sender is the new recipient.
            const who = incoming;
            setNotice({ kind: 'reply', text: who ? `Your turn. Add ${who}’s birthday and a few words.` : 'Your turn. Add their name, birthday and a few words.' });
        }
        consumePrefill();
        return true;
    }, [setFormData, startNewCard, minDate, maxDate]);

    useEffect(() => {
        const onPrefill = (event) => applyPrefill(event.detail || readPrefill());
        window.addEventListener(PREFILL_EVENT, onPrefill);
        return () => window.removeEventListener(PREFILL_EVENT, onPrefill);
    }, [applyPrefill]);

    // ── Deep links: ?wish&from, ?remix, ?plan, ?theme, ?from + mount prefill ─
    const paramsKey = searchParams.toString();
    useEffect(() => {
        if (appliedParamsRef.current === paramsKey) return;
        const firstRun = appliedParamsRef.current === null;
        appliedParamsRef.current = paramsKey;
        const sp = new URLSearchParams(paramsKey);
        const patch = {};
        let arrived = false;

        const wishParam = sp.get('wish');
        const fromParam = sp.get('from');
        if (wishParam) {
            patch.message = wishParam.slice(0, MESSAGE_MAX);
            wishTextRef.current = patch.message;
            // What the hub the wish came from hands over (src/lib/hubPrefill.js).
            const hub = fromParam ? getHubPrefill(fromParam) : null;
            if (hub) {
                if (RELATIONSHIPS.includes(hub.relationship)) patch.relationship = hub.relationship;
                const occasion = cleanOccasion(hub.occasion);
                if (occasion) {
                    patch.occasion = occasion;
                    const auto = occasionDateFor(occasion, latestRef.current.formData.birthdayDate, { minDate, maxDate });
                    if (auto) patch.birthdayDate = auto;
                }
                if (OCCASION_CARDS_ENABLED && hub.cardLang === 'hi') patch.cardLang = 'hi';
                if (Number.isInteger(hub.age)) patch.age = hub.age;
                // Never pre-pick a paid look the creator did not choose (a
                // festival's own look is free on its own card): the look
                // picker still suggests it ("For Mom"), unselected.
                if (PICKER_THEMES.includes(hub.theme) && isFreeLook(hub.theme, occasion)) patch.theme = hub.theme;
            }
            setNotice({ kind: 'wish', text: 'Selected wish loaded into your card. Enter their name below to begin.' });
            arrived = true;
        }
        // An explicit ?from= always beats first-touch UTM data.
        if (fromParam && CARD_SOURCE_RE.test(fromParam)) patch.source = fromParam;

        if (sp.get('remix')) {
            entryRef.current = 'remix';
            const rel = sp.get('relationship');
            const theme = sp.get('theme');
            if (rel && RELATIONSHIPS.includes(rel)) patch.relationship = rel;
            if (theme && PICKER_THEMES.includes(theme)) patch.theme = theme;
            if (!wishParam) setNotice({ kind: 'remix', text: 'Remix mode: the look is ready. Just add their name and make it yours.' });
            arrived = true;
        } else if (sp.get('theme') && PICKER_THEMES.includes(sp.get('theme'))) {
            patch.theme = sp.get('theme');
            arrived = true;
        }

        const plan = sp.get('plan');
        if (PLAN_PARAMS.includes(plan)) {
            setPlanIntent(plan);
            if (plan === 'premiere') setExtrasOpen(true);
            arrived = true;
        }

        if (Object.keys(patch).length) {
            setFormData((prev) => ({ ...prev, ...patch }));
        }

        // Marketing hand-off written before this chunk loaded.
        const prefilled = firstRun ? applyPrefill(readPrefill(), patch) : false;

        const cameFromCta = firstRun && typeof window !== 'undefined' && window.location.hash === '#create';
        if (arrived || prefilled || cameFromCta) {
            // Not cleared on cleanup: the ref above makes this run once per
            // URL, and StrictMode's re-run must not cancel the hand-off.
            setTimeout(() => {
                if (arrived) scrollToCreate();
                const field = document.getElementById('recipientName');
                if (field && document.activeElement !== field) {
                    try { field.focus({ preventScroll: true }); } catch { field.focus(); }
                }
            }, 120);
        }
    }, [paramsKey, setFormData, applyPrefill, minDate, maxDate]);

    // Draft restored at boot, but its photos could not be.
    useEffect(() => {
        if (!restoredPhotos || restoredToastRef.current) return;
        restoredToastRef.current = true;
        toast({ title: 'Your text is back. Photos need re-adding after a refresh.' });
    }, [restoredPhotos]);

    // ── Draft autosave (text, Premiere text inputs, photosCount) ──────────
    useEffect(() => {
        if (submittingRef.current) return undefined;
        const t = setTimeout(() => {
            if (submittingRef.current) return;
            try {
                if (formData.recipientName || formData.message || photos.length) {
                    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draftOf(formData, step)));
                }
            } catch { }
        }, 300);
        return () => clearTimeout(t);
    }, [formData, photos.length, step]);

    // ── Photo cap: the strongest free-to-paid signal, counted once ───────
    useEffect(() => {
        if (photoCapTrackedRef.current || photos.length < 4) return;
        photoCapTrackedRef.current = true;
        track('photo_cap_hit');
    }, [photos.length]);

    /** Focus whatever the last step change asked for (once). */
    const flushFocus = useCallback(() => {
        const target = pendingFocusRef.current;
        pendingFocusRef.current = null;
        if (!target) return;
        // Never pull focus out of a field they already tapped on the new step.
        const active = document.activeElement;
        if (target === 'heading' && active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
        const el = target === 'heading' ? headingRef.current : document.getElementById(target);
        if (!el) return;
        try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    }, []);

    // ── Step side effects ────────────────────────────────────────────────
    useEffect(() => {
        armedSubmit.current = false;
        if (prevStepRef.current !== step) {
            // A real step change (never the lazy mount, which may land while
            // they are typing in the hero): stop previews, drop focus so a
            // stray Enter/Space can't re-trigger the bar's new button.
            if (prevStepRef.current !== null) {
                stopAllAudioPreviews();
                try { document.activeElement?.blur?.(); } catch { }
                // …then land on the new step's title once it has entered, so
                // keyboard and screen-reader users hear where they are.
                if (!pendingFocusRef.current) pendingFocusRef.current = 'heading';
                setTimeout(flushFocus, reduce ? 60 : 900);
            }
            prevStepRef.current = step;
        }
        if (step === 3) setSongNext(wantsSong());
        if (step === 3 && !step3ViewedRef.current) {
            step3ViewedRef.current = true;
            track('create_step_3_view');
            if (PREMIERE_ENABLED && extrasOpen) trackOnce('premiere_extras_open');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step]);

    useEffect(() => () => {
        if (toneTimer.current) clearTimeout(toneTimer.current);
    }, []);

    // Warn before a reload or tab close would drop photos or a voice note
    // that only live in this tab until Generate.
    const hasLocalMedia = photos.some((p) => p && typeof p === 'object' && p.file && !p.url) || !!formData.voice?.blob;
    useEffect(() => {
        if (!hasLocalMedia) return undefined;
        const onBeforeUnload = (event) => {
            if (submittingRef.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [hasLocalMedia]);

    // Message grows from 4 to 10 rows.
    useLayoutEffect(() => {
        const el = messageRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight + 2, 266)}px`;
    }, [formData.message, step]);

    const validateStep1 = (fd = formData) => {
        if (!(fd.recipientName || '').trim()) {
            setNameError(NAME_ERROR);
            return 'recipientName';
        }
        if (fd.birthdayDate) {
            if (fd.birthdayDate < minDate) {
                setDateError('That date is more than 30 days ago. Belated wishes work up to 30 days late.');
                return 'birthdayDate';
            }
            if (fd.birthdayDate > maxDate) {
                setDateError('Please pick a birthday within the next 12 months.');
                return 'birthdayDate';
            }
        }
        return null;
    };

    const goNext = () => {
        if (step === 1) {
            const bad = validateStep1();
            if (bad) {
                haptic('tap');
                requestAnimationFrame(() => document.getElementById(bad)?.focus());
                return;
            }
        }
        setNameError('');
        setDateError('');
        haptic('tap');
        markStarted();
        markStep(step);
        navigateStep(Math.min(3, step + 1));
        scrollToFormTop();
    };

    const goBack = async () => {
        haptic('tap');
        await settleVoice();
        navigateStep(Math.max(1, step - 1));
        scrollToFormTop();
    };

    const goToDate = async () => {
        await settleVoice();
        pendingFocusRef.current = 'birthdayDate';
        navigateStep(1);
        scrollToFormTop();
    };

    // Enter in a text field moves forward instead of submitting the form.
    const onFormKeyDown = (event) => {
        if (event.key !== 'Enter' || event.nativeEvent?.isComposing) return;
        const t = event.target;
        if (!t || t.tagName !== 'INPUT') return;
        if (['checkbox', 'radio', 'file', 'button', 'submit'].includes(t.type)) return;
        event.preventDefault();
        // A city search uses Enter to choose a city (and never to move on).
        if (t.getAttribute('role') === 'combobox') return;
        if (step < 3) goNext();
    };

    // ── Message tools ─────────────────────────────────────────────────────
    const flashTone = (text, muted = false) => {
        setToneMsg({ text, muted });
        if (toneTimer.current) clearTimeout(toneTimer.current);
        toneTimer.current = setTimeout(() => setToneMsg({ text: '', muted: false }), 2600);
    };

    const handleTone = (tone) => {
        haptic('tap');
        const current = formData.message || '';
        const next = applyTone(current, tone, name).slice(0, MESSAGE_MAX);
        if (next.trim() === current.trim()) {
            // Nothing to change: say so, and leave no Undo behind.
            flashTone(current.trim() ? TONE_SAME[tone] : 'Write a few words first, or pick a wish', true);
            return;
        }
        undo.push(current);
        set({ message: next });
        flashTone(TONE_MSG[tone]);
    };

    const handleUndo = () => {
        if (!undo.canUndo) return;
        const prev = undo.pop();
        set({ message: prev ?? '' });
        flashTone('Back to your words');
    };

    const openWishes = () => {
        setWishMounted(true);
        setInspirationOpen(true);
    };

    // ── Look & sound ──────────────────────────────────────────────────────
    // Stable callbacks: ThemeCarousel, MusicRail and RelationshipPicker are
    // memoised, so typing the message never re-renders them.
    const onThemeChange = useCallback((id) => {
        set({ theme: id });
        if (isVipTheme(id)) {
            setSheenId(id);
            trackOnce('create_vip_theme_pick');
        } else {
            setSheenId(null);
        }
    }, [set]);

    const onMusicChange = useCallback((id) => {
        set({ music: id });
        if (isVipTrack(id)) trackOnce('create_vip_track_pick');
    }, [set]);

    const onRelationshipChange = useCallback((rel) => set({ relationship: rel }), [set]);

    // How it opens. Cities belong to the Paper plane only: leaving it clears them.
    const onEditionChange = useCallback((id) => {
        set({ edition: id, ...(id === 'plane' ? null : { fromPlace: null, toPlace: null }) });
        track('create_edition_pick', { label: id });
    }, [set]);
    const onFromPlaceChange = useCallback((place) => set({ fromPlace: place }), [set]);
    const onToPlaceChange = useCallback((place) => set({ toPlace: place }), [set]);
    const playOpening = useCallback((id) => {
        stopAllAudioPreviews();
        track('edition_preview', { label: `create:${id}` });
        setOpeningPlay(id);
    }, []);
    const preloadOpening = useCallback(() => {
        import('./create/OpeningPreview').catch(() => { });
    }, []);

    // Occasion cards (flag): the chip switches occasion; a dated occasion fills the date if it is empty.
    const onOccasionChange = (value) => {
        const occasion = cleanOccasion(value);
        const auto = occasionDateFor(occasion, formData.birthdayDate, { minDate, maxDate });
        set({ occasion, ...(auto ? { birthdayDate: auto } : null) });
        if (dateError) setDateError('');
    };

    // ── Photos & extras ───────────────────────────────────────────────────
    const setPhotos = useCallback((next) => {
        markStarted();
        setFormData((prev) => ({ ...prev, photos: typeof next === 'function' ? next(prev.photos || []) : next }));
    }, [markStarted, setFormData]);

    const toggleExtras = async (open) => {
        // Collapsing unmounts the recorder: keep a take that is mid-recording.
        if (!open) await settleVoice();
        setExtrasOpen(open);
        if (open) trackOnce('premiere_extras_open');
    };

    // Photo preparation (HEIC conversion, downscaling) reported by PhotoUploader.
    const photoJobRef = useRef(null);
    const onPhotoProcessing = useCallback((job) => {
        photoJobRef.current = job;
        setPhotoJob(job);
    }, []);

    const waitForPhotos = async () => {
        for (let i = 0; photoJobRef.current && i < 1800; i++) {
            await new Promise((resolve) => { setTimeout(resolve, 50); });
        }
    };

    // 'Create now, unlock next' creates the card now (free first), with the
    // VIP intent recorded so the post-create sheet opens on VIP.
    const commitVip = () => {
        setPlanIntent('vip');
        setVipSheetOpen(false);
        // Let the sheet close (and hand focus back) before the wrap overlay opens.
        setTimeout(() => { runSubmit(); }, reduce ? 60 : 280);
    };

    // ── Submit ────────────────────────────────────────────────────────────
    const runSubmit = async ({ skipPhotos = false } = {}) => {
        // One submission at a time (a double tap on Try again must not create two cards).
        if (submittingRef.current) return;
        const bad = validateStep1(latestRef.current.formData);
        if (bad) {
            pendingFocusRef.current = bad;
            if (latestRef.current.step === 1) flushFocus();
            else navigateStep(1);
            scrollToFormTop();
            return;
        }
        markStarted();
        markStep(3);
        track('create_submit');
        stopAllAudioPreviews();
        submittingRef.current = true;
        setWrap({ open: true, phase: 'ribbon', uploaded: 0, total: 0, error: null });

        // A voice note still recording and photos still being prepared are
        // part of this card: finish them first instead of dropping them.
        const hadLiveVoice = !!document.querySelector('[data-create-flow] [data-voice-recorder="recording"]');
        const voiceOk = await settleVoice();
        if (hadLiveVoice && !voiceOk) {
            toast({ title: 'Your voice note didn’t save', description: 'Your card is being created without it. You can record it again from the card.' });
        }
        if (!skipPhotos) await waitForPhotos();
        const fd = latestRef.current.formData;

        const raw = skipPhotos ? [] : (fd.photos || []);
        // Photos already uploaded on an earlier attempt keep their url and are
        // not sent twice; only local files that still need a home are queued.
        const jobs = raw
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => item && typeof item === 'object' && item.file && !item.url);
        setWrap((w) => ({ ...w, phase: jobs.length ? 'upload' : 'ribbon', uploaded: 0, total: jobs.length }));

        try {
            const results = await runPool(
                jobs,
                ({ item }) => uploadFile(item.file, { kind: 'photo', attempts: 2, filename: item.name }),
                { concurrency: 3, onProgress: (done) => setWrap((w) => ({ ...w, uploaded: done })) },
            );

            const finalPhotos = raw.map((item) => (typeof item === 'string' ? item : item?.url || null));
            const remaining = [...raw];
            let failedCount = 0;
            results.forEach((result, i) => {
                const { index, item } = jobs[i];
                if (result?.ok) {
                    finalPhotos[index] = result.value;
                    remaining[index] = { ...item, url: result.value };
                } else {
                    failedCount += 1;
                    console.warn(`Photo ${index + 1} upload failed:`, result?.error?.message || result?.error);
                }
            });
            const photoUrls = finalPhotos.filter((v) => typeof v === 'string' && v);
            if (jobs.length) setFormData((prev) => ({ ...prev, photos: remaining }));

            if (jobs.length > 0 && failedCount === jobs.length && photoUrls.length === 0) {
                track('create_failed');
                submittingRef.current = false;
                const reason = results.find((r) => !r.ok)?.error?.message;
                setWrap((w) => ({ ...w, error: { kind: 'photos', message: reason || 'Please check your connection and try again.' } }));
                return;
            }
            if (failedCount > 0) {
                track('create_partial_upload');
                toast({
                    title: `${failedCount} photo${failedCount === 1 ? '' : 's'} didn’t upload`,
                    description: 'Your card was created with the rest.',
                });
            }

            setWrap((w) => ({ ...w, phase: 'ribbon', uploaded: w.total }));

            let voiceUrl = null;
            const voiceBlob = PREMIERE_ENABLED ? fd.voice?.blob : null;
            if (voiceBlob && voiceUploadRef.current.blob === voiceBlob && voiceUploadRef.current.url) {
                voiceUrl = voiceUploadRef.current.url;
            } else if (voiceBlob) {
                try {
                    voiceUrl = await uploadFile(voiceBlob, { kind: 'voice', attempts: 2 });
                    voiceUploadRef.current = { blob: voiceBlob, url: voiceUrl };
                } catch (err) {
                    console.warn('Voice note upload failed:', err?.message || err);
                    toast({ title: 'Your voice note didn’t upload', description: 'Your card is fine. You can record it again from the card.' });
                }
            }

            const revealAt = PREMIERE_ENABLED && fd.revealAtMidnight && isFutureBirthday(fd.birthdayDate)
                ? new Date(`${fd.birthdayDate}T00:00:00`).toISOString()
                : null;
            const secretGift = PREMIERE_ENABLED ? (fd.secretGift || '').trim().slice(0, 140) : '';
            const born = PREMIERE_ENABLED && fd.born ? toBornPayload(fd.born) : undefined;
            // Paid openings are saved on a free card too (it goes live as the Gift box, as with looks).
            const openingId = offeredEdition(fd.edition);
            const cardOccasion = cleanOccasion(fd.occasion);
            const ageShown = agePrompt(cardOccasion).show;

            // First-touch campaign/referrer attribution when no internal
            // wish/age page already claimed the source. Server allowlists it.
            const source = fd.source || getAttributionSource();
            // Explicit allowlist: reminder fields are never sent from here.
            const body = {
                recipientName: fd.recipientName.trim(),
                relationship: fd.relationship || '',
                birthdayDate: fd.birthdayDate || '',
                age: !ageShown || fd.age === '' || fd.age == null ? '' : fd.age,
                senderName: (fd.senderName || '').trim(),
                message: fd.message || '',
                theme: normalizeTheme(fd.theme),
                music: fd.music || 'classic',
                // A URL, or { url, year?, month?, caption? } when the photo has a date or caption.
                photos: toPhotoEntries(raw.map((item, i) => (typeof item === 'string' ? item : { url: finalPhotos[i], meta: item?.meta }))),
                ...(source ? { source } : {}),
                ...(voiceUrl ? { voiceUrl } : {}),
                ...(revealAt ? { revealAt } : {}),
                ...(secretGift ? { secretGift } : {}),
                ...(born ? { born } : {}),
                ...(openingId !== 'classic' ? { edition: openingId } : {}),
                ...(openingId === 'plane' && fd.fromPlace?.id ? { fromPlaceId: fd.fromPlace.id } : {}),
                ...(openingId === 'plane' && fd.toPlace?.id ? { toPlaceId: fd.toPlace.id } : {}),
                ...(cardOccasion ? { occasion: cardOccasion } : {}),
                ...(OCCASION_CARDS_ENABLED && fd.cardLang === 'hi' ? { cardLang: 'hi' } : {}),
            };

            const res = await fetch('/api/birthday', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (data.success && data.id) {
                try {
                    window.localStorage.removeItem(DRAFT_KEY);
                    window.localStorage.setItem(`bgen_owner_${data.id}`, '1');
                    // Ownership secret — required by PATCH /api/birthday/[id].
                    // This browser is the only place it is kept.
                    if (data.editToken) window.localStorage.setItem(`bgen_edit_token_${data.id}`, data.editToken);
                } catch { }
                track('card_created', { cardId: data.id, label: entryRef.current || fd.source || undefined });
                noteOpeningIntent(openingPlan(openingId));
                haptic('success');
                setWrap((w) => ({ ...w, phase: 'lights' }));
                if (wantsSong()) {
                    // They asked for a song: the studio is next (the card page is one tap from there).
                    try { window.sessionStorage.removeItem(SONG_INTENT_KEY); } catch { }
                    router.push(`/songs/studio/${data.id}?from=create`);
                } else {
                    const warning = failedCount > 0 ? `&uploadWarning=${failedCount}` : '';
                    router.push(`/b/${data.id}?created=1${warning}`);
                }
                // Local previews are no longer needed once the card page takes over.
                const previews = raw.filter((p) => p && typeof p === 'object' && p.preview).map((p) => p.preview);
                setTimeout(() => previews.forEach((u) => { try { URL.revokeObjectURL(u); } catch { } }), 4000);
                return;
            }
            track('create_failed');
            submittingRef.current = false;
            setWrap((w) => ({ ...w, error: { kind: 'create', message: data.error || 'Something went wrong on our side.' } }));
        } catch (error) {
            console.error('Error creating page:', error);
            track('create_failed');
            submittingRef.current = false;
            const isNetworkErr = error?.message === 'Failed to fetch' || error?.name === 'TypeError';
            setWrap((w) => ({
                ...w,
                error: {
                    kind: 'create',
                    message: isNetworkErr ? 'The connection dropped while we were creating it.' : (error?.message || 'Something went wrong.'),
                },
            }));
        }
    };

    const handleSubmit = (event) => {
        event.preventDefault();
        if (step !== 3) {
            goNext();
            return;
        }
        // Only an explicit, armed click on Generate may submit.
        if (!armedSubmit.current || submittingRef.current) return;
        armedSubmit.current = false;
        runSubmit();
    };

    // ── Derived copy ──────────────────────────────────────────────────────
    const lockedCount = Math.max(0, photos.length - FREE_PHOTO_LIMIT);
    const messageLength = (formData.message || '').length;
    const hasOwnText = !!(formData.message || '').trim() && formData.message !== wishTextRef.current;
    const occasion = cleanOccasion(formData.occasion);
    const vipLook = isVipTheme(formData.theme) && !isFreeLook(formData.theme, occasion);
    const vipSong = isVipTrack(formData.music);
    const future = isFutureBirthday(formData.birthdayDate);
    const ageField = agePrompt(occasion);
    const edition = offeredEdition(formData.edition);
    const editionPlan = openingPlan(edition);
    const openingEntry = OPENINGS.find((o) => o.id === edition) || OPENINGS[0];
    const routeText = edition === 'plane' && formData.fromPlace && formData.toPlace ? `${formData.fromPlace.n} to ${formData.toPlace.n}` : '';
    const showGreeting = OCCASION_CARDS_ENABLED && (formData.cardLang === 'hi' || DEVANAGARI_RE.test(formData.message || ''));

    // Function variants resolved with AnimatePresence's `custom`, so the step
    // that is leaving uses the CURRENT direction (on Back it exits to the
    // right instead of keeping the forward direction it last rendered with).
    const stepVariantsFor = reduce
        ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0 } }, exit: { opacity: 0, transition: { duration: 0 } } }
        : STEP_VARIANTS;

    return (
        <>
            {/* Phones: html already carries scroll-padding-top (nav + step strip),
                so only a small gap here. Wider screens have no root padding:
                clear the nav (+ the step strip below 1024px) here. */}
            <div ref={topRef} className="scroll-mt-2 md:scroll-mt-[136px] lg:scroll-mt-[88px]" aria-hidden="true" />
            <form
                inert={wrap.open || openingPlay !== null || undefined}
                onSubmit={handleSubmit}
                onKeyDown={onFormKeyDown}
                noValidate
                aria-label="Create a birthday page"
                className="pt-5 lg:rounded-card lg:border lg:border-line lg:bg-surface lg:px-8 lg:pb-8 lg:pt-7 lg:shadow-soft"
            >
                <StepRibbon step={step} className="mb-6 hidden lg:grid" />

                {restoreNotice ? (
                    <div className="mb-5">
                        <Notice
                            onDismiss={() => setRestoreNotice(null)}
                            action={(
                                <button
                                    type="button"
                                    onClick={() => startNewCard({
                                        title: 'Started a new card',
                                        description: restoreNotice.name ? `Your card for ${restoreNotice.name} is set aside.` : 'Your earlier card is set aside.',
                                    })}
                                    className="press -ml-3 mt-0.5 inline-flex min-h-[44px] items-center rounded-full px-3 text-[15px] font-semibold text-brand-700 underline decoration-brand-700/30 underline-offset-4 fine:hover:decoration-brand-700"
                                >
                                    Start a new card
                                </button>
                            )}
                        >
                            {restoreNotice.name
                                ? <>Welcome back. Your card for <strong className="font-semibold">{restoreNotice.name}</strong> is just as you left it.</>
                                : 'Welcome back. Your card is just as you left it.'}
                        </Notice>
                    </div>
                ) : null}

                <div className="min-h-[440px]">
                    <AnimatePresence mode="wait" initial={false} custom={direction}>
                        <motion.div
                            key={step}
                            custom={direction}
                            variants={stepVariantsFor}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            onAnimationComplete={(definition) => {
                                if (definition === 'animate') flushFocus();
                            }}
                        >
                            <header className="mb-6">
                                <p className="hidden text-sm font-medium text-muted lg:block" aria-hidden="true">Step {step} of 3</p>
                                <h3
                                    id="create-step-title"
                                    ref={headingRef}
                                    tabIndex={-1}
                                    className="font-display text-display-m text-ink outline-none [text-wrap:balance] lg:mt-1"
                                >
                                    <span className="sr-only">{`Step ${step} of 3: `}</span>
                                    {step === 3 ? 'Add favorite photos' : STEP_TITLES[step]}
                                </h3>
                                <p className="mt-1 text-[15px] leading-relaxed text-muted">
                                    {step === 3 ? `${COUNTS.freePhotos} show free · up to ${COUNTS.maxPhotos} with VIP` : STEP_SUB[step]}
                                </p>
                            </header>

                            {step === 1 ? (
                                <div className="flex flex-col gap-6">
                                    {notice ? <Notice onDismiss={() => setNotice(null)}>{notice.text}</Notice> : null}

                                    {OCCASION_CARDS_ENABLED && occasion ? (
                                        <div>
                                            <label htmlFor="occasion" className={labelCls}>Celebrating</label>
                                            <div className="relative mt-2">
                                                <select
                                                    id="occasion"
                                                    name="occasion"
                                                    className={cn(inputCls, 'appearance-none pr-11', inputOk)}
                                                    value={occasion}
                                                    onChange={(e) => onOccasionChange(e.target.value)}
                                                >
                                                    <option value="birthday">Birthday</option>
                                                    {OCCASION_OPTIONS.map((o) => (
                                                        <option key={o.id} value={o.id}>{o.name}</option>
                                                    ))}
                                                </select>
                                                <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted" />
                                            </div>
                                        </div>
                                    ) : null}

                                    <div>
                                        <label htmlFor="recipientName" className={labelCls}>Their name</label>
                                        <input
                                            id="recipientName"
                                            name="recipientName"
                                            type="text"
                                            required
                                            aria-required="true"
                                            aria-invalid={nameError ? true : undefined}
                                            aria-describedby={nameError ? 'recipientName-error' : undefined}
                                            autoComplete="off"
                                            autoCapitalize="words"
                                            enterKeyHint="next"
                                            maxLength={80}
                                            placeholder="e.g. Ananya"
                                            className={cn(inputCls, 'mt-2', nameError ? inputBad : inputOk)}
                                            value={formData.recipientName}
                                            onChange={(e) => {
                                                set({ recipientName: e.target.value });
                                                if (e.target.value.trim()) setNameError('');
                                            }}
                                        />
                                        {nameError ? (
                                            <p id="recipientName-error" role="alert" className="mt-2 text-sm font-medium text-danger">{nameError}</p>
                                        ) : null}
                                    </div>

                                    <div>
                                        <p id="relationship-label" className={labelCls}>
                                            Who are they to you? <span className={optionalCls}>(optional)</span>
                                        </p>
                                        <div className="mt-2.5">
                                            <RelationshipPicker
                                                value={formData.relationship}
                                                onChange={onRelationshipChange}
                                                describedBy="relationship-label"
                                            />
                                        </div>
                                        {formData.relationship === 'Colleague' || formData.relationship === 'Boss' ? (
                                            <p className="mt-2.5 text-sm text-muted">
                                                Making this for work?{' '}
                                                <Link
                                                    href="/teams"
                                                    onClick={() => track('cta_click', { label: 'teams_link' })}
                                                    className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 underline decoration-1 underline-offset-4"
                                                >
                                                    Try BirthdayGen for Teams
                                                </Link>
                                            </p>
                                        ) : null}
                                    </div>

                                    <div>
                                        <div className={cn('grid gap-3', ageField.show ? 'grid-cols-[minmax(0,1fr)_7rem] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]' : 'grid-cols-1')}>
                                            <div className="flex flex-col">
                                                <label htmlFor="birthdayDate" className={labelCls}>
                                                    {dateLabel(occasion)} <span className={cn(optionalCls, 'text-sm')}>(optional)</span>
                                                </label>
                                                <input
                                                    id="birthdayDate"
                                                    name="birthdayDate"
                                                    type="date"
                                                    min={minDate}
                                                    max={maxDate}
                                                    aria-invalid={dateError ? true : undefined}
                                                    aria-describedby="birthdayDate-help"
                                                    className={cn(inputCls, 'mt-2 appearance-none px-3 [&::-webkit-date-and-time-value]:text-left', dateError ? inputBad : inputOk, !formData.birthdayDate && 'text-subtle')}
                                                    value={formData.birthdayDate || ''}
                                                    onChange={(e) => {
                                                        set({ birthdayDate: e.target.value });
                                                        if (dateError) setDateError('');
                                                    }}
                                                />
                                            </div>
                                            {ageField.show ? (
                                            <div className="flex flex-col">
                                                <label htmlFor="age" className={labelCls}>
                                                    {ageField.label}<span className="sr-only"> (optional)</span>
                                                </label>
                                                <input
                                                    id="age"
                                                    name="age"
                                                    type="number"
                                                    inputMode="numeric"
                                                    pattern="[0-9]*"
                                                    min="1"
                                                    max="120"
                                                    enterKeyHint="next"
                                                    placeholder={ageField.placeholder}
                                                    className={cn(inputCls, 'mt-2', inputOk)}
                                                    value={formData.age || ''}
                                                    onWheel={(e) => e.currentTarget.blur()}
                                                    onChange={(e) => {
                                                        const n = parseInt(e.target.value, 10);
                                                        set({ age: Number.isFinite(n) ? Math.min(120, Math.max(0, n)) : '' });
                                                    }}
                                                />
                                            </div>
                                            ) : null}
                                        </div>
                                        <p id="birthdayDate-help" role={dateError ? 'alert' : undefined} className={cn('mt-2 text-sm', dateError ? 'font-medium text-danger' : 'text-muted')}>
                                            {dateError || 'Add it to schedule a midnight surprise.'}
                                        </p>
                                        {ageField.chips && !formData.age ? (
                                            <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Quick age">
                                                {AGE_CHIPS.map((n) => (
                                                    <button
                                                        key={n}
                                                        type="button"
                                                        aria-label={`Age ${n}`}
                                                        onClick={() => {
                                                            haptic('select');
                                                            set({ age: n });
                                                        }}
                                                        className="press inline-flex h-11 min-w-[44px] items-center justify-center rounded-full border border-line-strong bg-surface px-3 text-[15px] font-medium tabular-nums text-ink fine:hover:border-ink/30"
                                                    >
                                                        {n}
                                                    </button>
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>

                                    <div>
                                        <label htmlFor="senderName" className={labelCls}>
                                            Your name <span className={optionalCls}>(they’ll see this)</span>
                                        </label>
                                        <input
                                            id="senderName"
                                            name="senderName"
                                            type="text"
                                            autoComplete="given-name"
                                            autoCapitalize="words"
                                            enterKeyHint="next"
                                            maxLength={80}
                                            placeholder="e.g. Aarav"
                                            className={cn(inputCls, 'mt-2', inputOk)}
                                            value={formData.senderName || ''}
                                            onChange={(e) => set({ senderName: e.target.value })}
                                        />
                                    </div>
                                </div>
                            ) : null}

                            {step === 2 ? (
                                <div className="flex flex-col gap-8">
                                    <div>
                                        <div className="flex items-end justify-between gap-3">
                                            <label htmlFor="message" className={labelCls}>
                                                Your message <span className={optionalCls}>(optional)</span>
                                            </label>
                                            <button
                                                type="button"
                                                onClick={openWishes}
                                                onPointerEnter={() => { import('./WishInspirationModal'); }}
                                                onFocus={() => { import('./WishInspirationModal'); }}
                                                className="press -mb-1 -mr-2 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold text-brand-700 fine:hover:bg-brand-50"
                                            >
                                                <Quote size={16} strokeWidth={1.75} aria-hidden="true" />
                                                Pick a wish
                                            </button>
                                        </div>
                                        <textarea
                                            ref={messageRef}
                                            id="message"
                                            name="message"
                                            rows={4}
                                            maxLength={MESSAGE_MAX}
                                            placeholder={`Write something only you would say${name ? ` to ${name}` : ''}…`}
                                            className={cn(
                                                'mt-2 block min-h-[120px] w-full resize-none rounded-xl border bg-surface px-4 py-3 text-base leading-6 text-ink placeholder:text-subtle',
                                                'transition-[border-color,box-shadow] duration-160 focus:outline-none focus:ring-4',
                                                inputOk,
                                            )}
                                            value={formData.message}
                                            onChange={(e) => {
                                                if (undo.canUndo) undo.clear();
                                                set({ message: e.target.value });
                                            }}
                                        />
                                        <div className="mt-3 flex flex-wrap items-center gap-2">
                                            {[
                                                { tone: 'warmer', label: 'Warmer', icon: Heart },
                                                { tone: 'funnier', label: 'Funnier', icon: Laugh },
                                                { tone: 'shorter', label: 'Shorter', icon: Scissors },
                                            ].map(({ tone, label, icon: Icon }) => (
                                                <button
                                                    key={tone}
                                                    type="button"
                                                    onClick={() => handleTone(tone)}
                                                    className="press inline-flex h-11 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[15px] font-medium text-ink fine:hover:border-ink/30"
                                                >
                                                    <Icon size={16} strokeWidth={1.75} aria-hidden="true" className="text-brand-600" />
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                        <div
                                            className={cn(
                                                'mt-1 flex items-center justify-between gap-3 text-sm',
                                                toneMsg.text || undo.canUndo || messageLength > MESSAGE_COUNTER_FROM ? 'min-h-[44px]' : 'min-h-[4px]',
                                            )}
                                        >
                                            <p aria-live="polite" className={cn('font-medium', toneMsg.muted ? 'text-muted' : 'text-success')}>{toneMsg.text}</p>
                                            <div className="flex items-center gap-3">
                                                {messageLength > MESSAGE_COUNTER_FROM ? (
                                                    <p className={cn('tabular-nums', messageLength >= MESSAGE_MAX ? 'font-medium text-danger' : 'text-muted')}>
                                                        {messageLength.toLocaleString('en-IN')} / {MESSAGE_MAX.toLocaleString('en-IN')}
                                                    </p>
                                                ) : null}
                                                {undo.canUndo ? (
                                                    <motion.button
                                                        type="button"
                                                        onClick={handleUndo}
                                                        initial={reduce ? false : { opacity: 0, scale: 0.9 }}
                                                        animate={{ opacity: 1, scale: 1 }}
                                                        className="press -mr-3 inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold text-brand-700 fine:hover:bg-brand-50"
                                                    >
                                                        <Undo2 size={16} strokeWidth={1.75} aria-hidden="true" />
                                                        Undo
                                                    </motion.button>
                                                ) : null}
                                            </div>
                                        </div>
                                        {showGreeting ? (
                                            <div role="radiogroup" aria-label="Greeting on the card" className="mt-1 flex flex-wrap items-center gap-2">
                                                <span aria-hidden="true" className="mr-1 text-sm font-medium text-muted">Greeting</span>
                                                {GREETINGS.map((g, index) => {
                                                    const checked = (formData.cardLang || '') === g.value;
                                                    return (
                                                        <button
                                                            key={g.value || 'en'}
                                                            type="button"
                                                            role="radio"
                                                            lang={g.lang}
                                                            aria-checked={checked}
                                                            tabIndex={checked ? 0 : -1}
                                                            onClick={() => set({ cardLang: g.value || null })}
                                                            onKeyDown={(event) => radioArrowKeys(event, index, GREETINGS.length, (i) => {
                                                                set({ cardLang: GREETINGS[i].value || null });
                                                                event.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[i]?.focus();
                                                            })}
                                                            className={cn(
                                                                'press inline-flex h-11 items-center rounded-full px-4 text-[15px] font-medium',
                                                                checked ? 'bg-ink text-white' : 'border border-line-strong bg-surface text-ink fine:hover:border-ink/30',
                                                            )}
                                                        >
                                                            {g.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : null}
                                    </div>

                                    <ThemeCarousel
                                        value={formData.theme}
                                        onChange={onThemeChange}
                                        name={name}
                                        relationship={formData.relationship}
                                        sheenId={sheenId}
                                    />

                                    <EditionPicker
                                        value={edition}
                                        onChange={onEditionChange}
                                        onPlay={playOpening}
                                        onPlayIntent={preloadOpening}
                                        name={name}
                                        fromPlace={formData.fromPlace}
                                        toPlace={formData.toPlace}
                                        onFromChange={onFromPlaceChange}
                                        onToChange={onToPlaceChange}
                                    />

                                    <MusicRail value={formData.music || 'classic'} onChange={onMusicChange} />
                                </div>
                            ) : null}

                            {step === 3 ? (
                                <div className="flex flex-col gap-6">
                                    <div>
                                        <PhotoUploader
                                            photos={photos}
                                            setPhotos={setPhotos}
                                            maxPhotos={MAX_PHOTOS}
                                            freeLimit={FREE_PHOTO_LIMIT}
                                            pending={photoJob}
                                            onProcessingChange={onPhotoProcessing}
                                        />
                                        {photos.length > FREE_PHOTO_LIMIT ? (
                                            <motion.div
                                                initial={reduce ? false : { opacity: 0, y: 8 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                className="mt-4 rounded-2xl border border-gold-600/40 bg-gold-soft p-4"
                                            >
                                                <div className="flex gap-3">
                                                    <span aria-hidden="true" className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-gold-400">
                                                        <Lock size={15} strokeWidth={2} />
                                                    </span>
                                                    <div className="text-[15px] leading-relaxed text-gold-800">
                                                        <p className="font-semibold">Photos 4 to 12 unlock with VIP.</p>
                                                        <p>
                                                            They’re saved with your card. Unlock all {photos.length} for <Price tier="card_vip" /> right after you create.
                                                        </p>
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        track('photo_cap_upsell_click');
                                                        setVipSheetOpen(true);
                                                    }}
                                                    className="press mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-white fine:hover:bg-ink-2"
                                                >
                                                    <Crown size={16} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                                                    Keep all {photos.length} photos with VIP
                                                </button>
                                            </motion.div>
                                        ) : null}
                                    </div>

                                    {photos.length >= 2 ? (
                                        <PhotoYearsRow
                                            photos={photos}
                                            setPhotos={setPhotos}
                                            birthdayDate={formData.birthdayDate}
                                            age={ageField.show ? formData.age : ''}
                                        />
                                    ) : null}

                                    <PremiereExtras
                                        open={extrasOpen}
                                        onOpenChange={toggleExtras}
                                        birthdayDate={formData.birthdayDate}
                                        revealAtMidnight={!!formData.revealAtMidnight}
                                        onRevealChange={(v) => set({ revealAtMidnight: v })}
                                        voice={formData.voice || null}
                                        onVoiceChange={(v) => set({ voice: v })}
                                        secretGift={formData.secretGift || ''}
                                        onSecretGiftChange={(v) => set({ secretGift: v })}
                                        born={formData.born || null}
                                        onBornChange={(v) => set({ born: v })}
                                        age={(ageField.show && parseInt(formData.age, 10)) || null}
                                        onGoToDate={goToDate}
                                        onEvent={(e, x) => track(e, x)}
                                    />

                                    <section aria-labelledby="gets-title" className="rounded-card border border-line bg-surface px-4 pt-4 sm:px-5">
                                        <h4 id="gets-title" className="text-[15px] font-semibold text-ink">
                                            What {name || 'they'} get{name ? 's' : ''}
                                        </h4>
                                        <ul className="mt-1 divide-y divide-line">
                                            <GetsRow icon={Cake} kind="free">
                                                {occasion ? 'Gift reveal, a celebration moment and confetti' : 'Gift reveal, real candles and confetti'}
                                            </GetsRow>
                                            <GetsRow icon={Palette} kind={vipLook ? 'vip' : 'free'}>
                                                {vipLook
                                                    ? <>{themeName(freeThemeFor(formData.theme))} now · <strong className="font-semibold">{themeName(formData.theme)}</strong> with VIP</>
                                                    : themeName(formData.theme)}
                                            </GetsRow>
                                            <GetsRow icon={Music2} kind={vipSong ? 'vip' : 'free'}>
                                                {vipSong
                                                    ? <>Classic now · <strong className="font-semibold">{getTrackName(formData.music)}</strong> with VIP</>
                                                    : formData.music === 'off' ? 'No music' : getTrackName('classic')}
                                            </GetsRow>
                                            {editionPlan !== 'free' ? (
                                                <GetsRow icon={PackageOpen} kind={editionPlan}>
                                                    Gift box now · <strong className="font-semibold">{openingEntry.name}</strong>
                                                    {routeText ? ` (${routeText})` : ''} with {editionPlan === 'premiere' ? 'Premiere' : 'VIP'}
                                                </GetsRow>
                                            ) : null}
                                            <GetsRow icon={Camera} kind={lockedCount ? 'vip' : 'free'}>
                                                {photos.length === 0
                                                    ? 'No photos yet'
                                                    : lockedCount
                                                        ? <>{FREE_PHOTO_LIMIT} photos now · <strong className="font-semibold">{lockedCount} saved for VIP</strong></>
                                                        : `${photos.length} photo${photos.length === 1 ? '' : 's'}`}
                                            </GetsRow>
                                            {PREMIERE_ENABLED && formData.voice ? (
                                                <GetsRow icon={Mic} kind="premiere">Voice note saved · plays with Premiere</GetsRow>
                                            ) : null}
                                            {PREMIERE_ENABLED && formData.revealAtMidnight && future ? (
                                                <GetsRow icon={MoonStar} kind="premiere">Opens at 12:00 AM on {formatBirthday(formData.birthdayDate)} · with Premiere</GetsRow>
                                            ) : null}
                                            {PREMIERE_ENABLED && (formData.secretGift || '').trim() ? (
                                                <GetsRow icon={Gift} kind="premiere">Secret gift saved · revealed with Premiere</GetsRow>
                                            ) : null}
                                            {PREMIERE_ENABLED && formData.born ? (
                                                <GetsRow icon={Stars} kind="premiere">The sky they were born under saved · shown with Premiere</GetsRow>
                                            ) : null}
                                            <GetsRow icon={Link2} kind="free">A WhatsApp-ready link, no signup</GetsRow>
                                        </ul>
                                    </section>
                                </div>
                            ) : null}
                        </motion.div>
                    </AnimatePresence>
                </div>

                <StickyActionBar className="-mx-4 mt-8 max-lg:!bg-paper lg:mx-0 lg:pt-6 lg:shadow-[inset_0_1px_0_rgba(28,25,23,0.08)]">
                        <div className="flex w-full flex-col gap-0.5 py-1.5 lg:py-0">
                            <div className="flex items-center gap-3">
                                {step > 1 ? (
                                    <button
                                        type="button"
                                        onClick={goBack}
                                        aria-label="Back"
                                        className="press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-ink fine:hover:bg-paper-2"
                                    >
                                        <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
                                    </button>
                                ) : null}
                                {step < 3 ? (
                                    <button type="button" onClick={goNext} className={primaryCta}>
                                        <span className="truncate">{STEP_CTA[step]}</span>
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                                    </button>
                                ) : (
                                    <GenerateButton
                                        key="generate"
                                        busy={wrap.open && !wrap.error}
                                        preparing={photoJob}
                                        onArmedClick={() => {
                                            armedSubmit.current = true;
                                        }}
                                    />
                                )}
                            </div>
                            {step === 3 ? (
                                <p className="text-center text-xs leading-4 text-muted lg:mt-2 lg:text-sm" aria-live="polite">
                                    {photoJob
                                        ? 'Getting your photos ready. Generate unlocks in a moment.'
                                        : songNext ? (
                                            <>
                                                Next: write {name ? `${name}’s` : 'their'} song · <Price tier="song" /> only when you record it
                                            </>
                                        ) : (
                                            <>
                                                Free · no signup · VIP <Price tier="card_vip" />
                                                {PREMIERE_ENABLED ? <> or Premiere <Price tier="card_premiere" /></> : null} if you upgrade
                                            </>
                                        )}
                                </p>
                            ) : null}
                        </div>
                </StickyActionBar>
            </form>

            {wishMounted ? (
                <WishInspirationModal
                    isOpen={inspirationOpen}
                    onClose={() => setInspirationOpen(false)}
                    relationship={formData.relationship}
                    hasOwnText={hasOwnText}
                    onSelectWish={(text) => {
                        wishTextRef.current = text;
                        undo.clear();
                        set({ message: text });
                    }}
                />
            ) : null}

            {openingPlay ? (
                <OpeningPreview
                    open
                    edition={openingPlay}
                    form={formData}
                    selected={edition}
                    onUse={onEditionChange}
                    onClose={() => setOpeningPlay(null)}
                />
            ) : null}

            <VipExplainerSheet open={vipSheetOpen} onClose={() => setVipSheetOpen(false)} data={formData} onCommit={commitVip} />

            <WrapOverlay
                open={wrap.open}
                phase={wrap.phase}
                uploaded={wrap.uploaded}
                total={wrap.total}
                name={name}
                error={wrap.error}
                onRetry={() => runSubmit()}
                onSkipPhotos={() => runSubmit({ skipPhotos: true })}
                onBack={() => {
                    setWrap((w) => ({ ...w, open: false, error: null }));
                    // The overlay took focus; hand it back to Generate, not <body>.
                    setTimeout(() => {
                        const btn = document.getElementById('generate-btn');
                        try { btn?.focus({ preventScroll: true }); } catch { btn?.focus(); }
                    }, 50);
                }}
            />
        </>
    );
}
