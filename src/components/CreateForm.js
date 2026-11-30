'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
    ArrowLeft, ArrowRight, Cake, Camera, Crown, Gift, Heart, Laugh, Link2, Lock, Mic, MoonStar,
    Music2, Palette, Quote, Scissors, Sparkles, Undo2, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getAttributionSource } from '@/lib/attribution';
import { track } from '@/lib/track';
import { haptic, stepVariants } from '@/lib/motion';
import { FREE_PHOTO_LIMIT, MAX_PHOTOS, PICKER_THEMES } from '@/lib/entitlements';
import { COUNTS, PREMIERE_ENABLED } from '@/lib/pricing';
import {
    consumePrefill, getPlanIntent, markCreateStarted, PREFILL_EVENT, readPrefill, scrollToCreate, setPlanIntent,
} from '@/lib/prefill';
import { runPool, uploadFile } from '@/lib/upload';
import { ALL_TRACKS, getTrackName, stopAllAudioPreviews } from '@/lib/music';
import PhotoUploader from './PhotoUploader';
import StickyActionBar from './ui/StickyActionBar';
import { toast } from './ui/toast';
import { Price } from './ui/Price';
import RelationshipPicker, { RELATIONSHIPS } from './create/RelationshipPicker';
import ThemeCarousel, { freeThemeFor, isVipTheme, normalizeTheme, themeName } from './create/ThemeCarousel';
import MusicRail, { isVipTrack } from './create/MusicRail';
import PremiereExtras, { formatBirthday, isFutureBirthday } from './create/PremiereExtras';
import VipExplainerSheet from './create/VipExplainerSheet';
import WrapOverlay from './create/WrapOverlay';
import { StepRibbon, STEP_TITLES } from './create/StepStrip';
import useUndoStack from './create/useUndoStack';

const WishInspirationModal = dynamic(() => import('./WishInspirationModal'), { ssr: false });

const DRAFT_KEY = 'birthdaygen-draft-v1';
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

// Wish/age hubs → relationship + look. Only picker themes.
const FROM_MAP = {
    'wishes/best-friend': { relationship: 'Best Friend', theme: 'fun' },
    'wishes/mom': { relationship: 'Mom', theme: 'princess' },
    'wishes/dad': { relationship: 'Dad', theme: 'elegant' },
    'wishes/sister': { relationship: 'Sister', theme: 'princess' },
    'wishes/brother': { relationship: 'Brother', theme: 'retro' },
    'wishes/romantic': { relationship: 'Partner', theme: 'royal' },
    'wishes/husband': { relationship: 'Husband', theme: 'royal' },
    'wishes/wife': { relationship: 'Wife', theme: 'royal' },
    'wishes/boyfriend': { relationship: 'Boyfriend', theme: 'midnight' },
    'wishes/girlfriend': { relationship: 'Girlfriend', theme: 'princess' },
    'wishes/son': { relationship: 'Son', theme: 'retro' },
    'wishes/daughter': { relationship: 'Daughter', theme: 'princess' },
    'wishes/grandma': { relationship: 'Grandma', theme: 'elegant' },
    'wishes/grandpa': { relationship: 'Grandpa', theme: 'elegant' },
    'wishes/coworker': { relationship: 'Colleague', theme: 'elegant' },
    'wishes/teacher': { relationship: 'Teacher', theme: 'elegant' },
    'wishes/funny': { relationship: 'Friend', theme: 'fun' },
    'wishes/short-sweet': { relationship: 'Friend', theme: 'fun' },
};

const SOURCE_RE = /^(wishes|ages)\/[a-z0-9-]+$/;
const PLAN_PARAMS = ['vip', 'premiere', 'group'];

const inputCls = 'h-[52px] w-full rounded-xl border bg-surface px-4 text-base text-ink placeholder:text-subtle transition-[border-color,box-shadow] duration-160 focus:outline-none focus:ring-4';
const inputOk = 'border-line-strong focus:border-brand-600 focus:ring-brand-600/15';
const inputBad = 'border-danger focus:border-danger focus:ring-danger/15';
const labelCls = 'block text-[15px] font-semibold leading-6 text-ink';
const optionalCls = 'font-normal text-muted';
const primaryCta = 'press inline-flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-brand-600 px-5 text-base font-semibold text-white fine:hover:bg-brand-700 fine:hover:shadow-glow-flame disabled:cursor-not-allowed';

function applyTone(message, tone, name) {
    const base = (message || '').trim();
    if (tone === 'warmer') {
        if (!base) return `${name ? `${name}, you` : 'You'} mean more to me than words can say. Today is all about celebrating your kindness, your laughter, and everything that makes you you. I hope this year wraps you in as much love as you give away every day. 💜`;
        let out = base;
        if (!/love|dear|special|grateful|thank/i.test(out)) {
            out = `${name ? `${name}, ` : ''}from the bottom of my heart, ${out.charAt(0).toLowerCase() + out.slice(1)}`;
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
 * visit carries a ?wish or ?remix hand-off, which always wins. Photos can
 * never be restored (they only live in memory until Generate), so the draft
 * records how many there were.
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
        };
        if (typeof d.source === 'string' && SOURCE_RE.test(d.source)) fields.source = d.source;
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
        photosCount: (formData.photos || []).length,
        savedStep: step,
        savedAt: Date.now(),
    };
}

function Notice({ children, onDismiss }) {
    return (
        <div className="flex items-start gap-3 rounded-2xl border border-brand-200 bg-brand-50 py-2 pl-4 pr-1 text-ink">
            <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" className="mt-[11px] shrink-0 text-brand-600" />
            <p className="min-w-0 flex-1 py-2 text-[15px] leading-relaxed">{children}</p>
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

/** Generate: arms ~800ms after step 3 opens and shows it by filling 60% → 100%. */
function GenerateButton({ busy, onArmedClick }) {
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
                disabled={busy}
                aria-busy={busy || undefined}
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
                <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" className="hidden shrink-0 min-[380px]:block" />
                <span className="truncate">Generate Free Birthday Page</span>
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

export default function CreateForm({ formData, setFormData, step, direction = 1, goToStep, restoredPhotos = 0 }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const reduce = useReducedMotion();
    const undo = useUndoStack(5);

    const [nameError, setNameError] = useState('');
    const [dateError, setDateError] = useState('');
    const [toneMsg, setToneMsg] = useState('');
    const [notice, setNotice] = useState(null);
    const [inspirationOpen, setInspirationOpen] = useState(false);
    const [wishMounted, setWishMounted] = useState(false);
    const [vipSheetOpen, setVipSheetOpen] = useState(false);
    const [sheenId, setSheenId] = useState(null);
    const [extrasOpen, setExtrasOpen] = useState(() => getPlanIntent() === 'premiere' || searchParams.get('plan') === 'premiere');
    const [wrap, setWrap] = useState({ open: false, phase: 'ribbon', uploaded: 0, total: 0, error: null });
    const [{ minDate, maxDate }] = useState(dateBounds);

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

    // ── Prefill hand-off (hero, try-on, pricing, remix…) ─────────────────
    const applyPrefill = useCallback((p) => {
        if (!p || typeof p !== 'object') return false;
        setFormData((prev) => {
            const patch = {};
            const incoming = typeof p.recipientName === 'string' ? p.recipientName.trim() : '';
            if (incoming && (!prev.recipientName.trim() || p.source === 'hero')) patch.recipientName = incoming.slice(0, 80);
            if (p.source === 'remix' && typeof p.senderName === 'string' && p.senderName.trim()) patch.senderName = p.senderName.trim().slice(0, 80);
            if (RELATIONSHIPS.includes(p.relationship)) patch.relationship = p.relationship;
            if (PICKER_THEMES.includes(p.theme)) patch.theme = p.theme;
            return Object.keys(patch).length ? { ...prev, ...patch } : prev;
        });
        if (PLAN_PARAMS.includes(p.plan)) {
            setPlanIntent(p.plan);
            if (p.plan === 'premiere') setExtrasOpen(true);
        }
        if (p.source === 'remix') {
            const who = typeof p.senderName === 'string' ? p.senderName.trim() : '';
            setNotice({ kind: 'remix', text: who ? `Your turn, ${who}. Who’s next?` : 'Your turn. Who’s next?' });
        }
        consumePrefill();
        return true;
    }, [setFormData]);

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
            if (fromParam && FROM_MAP[fromParam]) {
                patch.relationship = FROM_MAP[fromParam].relationship;
                patch.theme = FROM_MAP[fromParam].theme;
            } else if (fromParam) {
                const ageMatch = fromParam.match(/^ages\/(\d+)$/);
                if (ageMatch) patch.age = parseInt(ageMatch[1], 10);
            }
            setNotice({ kind: 'wish', text: 'Selected wish loaded into your card. Enter their name below to begin.' });
            arrived = true;
        }
        // An explicit ?from= always beats first-touch UTM data.
        if (fromParam && SOURCE_RE.test(fromParam)) patch.source = fromParam;

        if (sp.get('remix')) {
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
        const prefilled = firstRun ? applyPrefill(readPrefill()) : false;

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
    }, [paramsKey, setFormData, applyPrefill]);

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
            }
            prevStepRef.current = step;
        }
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

    // Message grows from 4 to 10 rows.
    useLayoutEffect(() => {
        const el = messageRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight + 2, 266)}px`;
    }, [formData.message, step]);

    const scrollToFormTop = () => {
        const el = topRef.current;
        if (!el) return;
        const top = el.getBoundingClientRect().top;
        if (top >= 112 && top < window.innerHeight * 0.5) return;
        el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    };

    const validateStep1 = () => {
        if (!formData.recipientName.trim()) {
            setNameError(NAME_ERROR);
            return 'recipientName';
        }
        if (formData.birthdayDate) {
            if (formData.birthdayDate < minDate) {
                setDateError('That date is more than 30 days ago. Belated wishes work up to 30 days late.');
                return 'birthdayDate';
            }
            if (formData.birthdayDate > maxDate) {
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
        goToStep(Math.min(3, step + 1));
        scrollToFormTop();
    };

    const goBack = () => {
        haptic('tap');
        goToStep(Math.max(1, step - 1));
        scrollToFormTop();
    };

    const goToDate = () => {
        goToStep(1);
        scrollToFormTop();
        setTimeout(() => document.getElementById('birthdayDate')?.focus(), reduce ? 50 : 420);
    };

    // Enter in a text field moves forward instead of submitting the form.
    const onFormKeyDown = (event) => {
        if (event.key !== 'Enter' || event.nativeEvent?.isComposing) return;
        const t = event.target;
        if (!t || t.tagName !== 'INPUT') return;
        if (['checkbox', 'radio', 'file', 'button', 'submit'].includes(t.type)) return;
        event.preventDefault();
        if (step < 3) goNext();
    };

    // ── Message tools ─────────────────────────────────────────────────────
    const flashTone = (text) => {
        setToneMsg(text);
        if (toneTimer.current) clearTimeout(toneTimer.current);
        toneTimer.current = setTimeout(() => setToneMsg(''), 2600);
    };

    const handleTone = (tone) => {
        haptic('tap');
        undo.push(formData.message || '');
        set({ message: applyTone(formData.message, tone, name).slice(0, MESSAGE_MAX) });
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

    // ── Photos & extras ───────────────────────────────────────────────────
    const setPhotos = useCallback((next) => {
        markStarted();
        setFormData((prev) => ({ ...prev, photos: typeof next === 'function' ? next(prev.photos || []) : next }));
    }, [markStarted, setFormData]);

    const toggleExtras = (open) => {
        setExtrasOpen(open);
        if (open) trackOnce('premiere_extras_open');
    };

    const commitVip = () => {
        setPlanIntent('vip');
        setVipSheetOpen(false);
        setTimeout(() => {
            const btn = document.getElementById('generate-btn');
            if (!btn) return;
            try { btn.focus({ preventScroll: true }); } catch { btn.focus(); }
            btn.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
        }, 80);
    };

    // ── Submit ────────────────────────────────────────────────────────────
    const runSubmit = async ({ skipPhotos = false } = {}) => {
        // One submission at a time (a double tap on Try again must not create two cards).
        if (submittingRef.current) return;
        const bad = validateStep1();
        if (bad) {
            goToStep(1);
            scrollToFormTop();
            setTimeout(() => document.getElementById(bad)?.focus(), reduce ? 50 : 420);
            return;
        }
        markStarted();
        markStep(3);
        track('create_submit');
        stopAllAudioPreviews();
        submittingRef.current = true;

        const raw = skipPhotos ? [] : photos;
        // Photos already uploaded on an earlier attempt keep their url and are
        // not sent twice; only local files that still need a home are queued.
        const jobs = raw
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => item && typeof item === 'object' && item.file && !item.url);
        setWrap({ open: true, phase: jobs.length ? 'upload' : 'ribbon', uploaded: 0, total: jobs.length, error: null });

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
            const voiceBlob = PREMIERE_ENABLED ? formData.voice?.blob : null;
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

            const revealAt = PREMIERE_ENABLED && formData.revealAtMidnight && isFutureBirthday(formData.birthdayDate)
                ? new Date(`${formData.birthdayDate}T00:00:00`).toISOString()
                : null;
            const secretGift = PREMIERE_ENABLED ? (formData.secretGift || '').trim().slice(0, 140) : '';

            // First-touch campaign/referrer attribution when no internal
            // wish/age page already claimed the source. Server allowlists it.
            const source = formData.source || getAttributionSource();
            // Explicit allowlist: reminder fields are never sent from here.
            const body = {
                recipientName: formData.recipientName.trim(),
                relationship: formData.relationship || '',
                birthdayDate: formData.birthdayDate || '',
                age: formData.age === '' || formData.age == null ? '' : formData.age,
                senderName: (formData.senderName || '').trim(),
                message: formData.message || '',
                theme: normalizeTheme(formData.theme),
                music: formData.music || 'classic',
                photos: photoUrls,
                ...(source ? { source } : {}),
                ...(voiceUrl ? { voiceUrl } : {}),
                ...(revealAt ? { revealAt } : {}),
                ...(secretGift ? { secretGift } : {}),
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
                track('card_created');
                haptic('success');
                setWrap((w) => ({ ...w, phase: 'lights' }));
                const warning = failedCount > 0 ? `&uploadWarning=${failedCount}` : '';
                router.push(`/b/${data.id}?created=1${warning}`);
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
    const vipLook = isVipTheme(formData.theme);
    const vipSong = isVipTrack(formData.music);
    const future = isFutureBirthday(formData.birthdayDate);

    // Function variants resolved with AnimatePresence's `custom`, so the step
    // that is leaving uses the CURRENT direction (on Back it exits to the
    // right instead of keeping the forward direction it last rendered with).
    const stepVariantsFor = reduce
        ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0 } }, exit: { opacity: 0, transition: { duration: 0 } } }
        : STEP_VARIANTS;

    return (
        <>
            <div ref={topRef} className="scroll-mt-[136px]" aria-hidden="true" />
            <form
                inert={wrap.open || undefined}
                onSubmit={handleSubmit}
                onKeyDown={onFormKeyDown}
                noValidate
                aria-label="Create a birthday page"
                className="pt-5 lg:rounded-card lg:border lg:border-line lg:bg-surface lg:px-8 lg:pb-8 lg:pt-7 lg:shadow-soft"
            >
                <StepRibbon step={step} className="mb-6 hidden lg:grid" />

                <div className="min-h-[440px]">
                    <AnimatePresence mode="wait" initial={false} custom={direction}>
                        <motion.div
                            key={step}
                            custom={direction}
                            variants={stepVariantsFor}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                        >
                            <header className="mb-6">
                                <p className="hidden text-sm font-medium text-muted lg:block">Step {step} of 3</p>
                                <h3 className="font-display text-display-m text-ink [text-wrap:balance] lg:mt-1">
                                    {step === 3 ? 'Add favorite photos' : STEP_TITLES[step]}
                                </h3>
                                <p className="mt-1 text-[15px] leading-relaxed text-muted">
                                    {step === 3 ? `${COUNTS.freePhotos} show free · up to ${COUNTS.maxPhotos} with VIP` : STEP_SUB[step]}
                                </p>
                            </header>

                            {step === 1 ? (
                                <div className="flex flex-col gap-6">
                                    {notice ? <Notice onDismiss={() => setNotice(null)}>{notice.text}</Notice> : null}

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
                                    </div>

                                    <div>
                                        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                                            <div className="flex flex-col">
                                                <label htmlFor="birthdayDate" className={labelCls}>
                                                    Their birthday <span className={cn(optionalCls, 'text-sm')}>(optional)</span>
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
                                            <div className="flex flex-col">
                                                <label htmlFor="age" className={labelCls}>
                                                    Turning<span className="sr-only"> (optional)</span>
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
                                                    placeholder="e.g. 21"
                                                    className={cn(inputCls, 'mt-2', inputOk)}
                                                    value={formData.age || ''}
                                                    onWheel={(e) => e.currentTarget.blur()}
                                                    onChange={(e) => {
                                                        const n = parseInt(e.target.value, 10);
                                                        set({ age: Number.isFinite(n) ? Math.min(120, Math.max(0, n)) : '' });
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <p id="birthdayDate-help" role={dateError ? 'alert' : undefined} className={cn('mt-2 text-sm', dateError ? 'font-medium text-danger' : 'text-muted')}>
                                            {dateError || 'Add it to schedule a midnight surprise.'}
                                        </p>
                                        {!formData.age ? (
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
                                                toneMsg || undo.canUndo || messageLength > MESSAGE_COUNTER_FROM ? 'min-h-[44px]' : 'min-h-[4px]',
                                            )}
                                        >
                                            <p aria-live="polite" className="font-medium text-success">{toneMsg}</p>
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
                                    </div>

                                    <ThemeCarousel
                                        value={formData.theme}
                                        onChange={onThemeChange}
                                        name={name}
                                        relationship={formData.relationship}
                                        sheenId={sheenId}
                                    />

                                    <MusicRail value={formData.music || 'classic'} onChange={onMusicChange} />
                                </div>
                            ) : null}

                            {step === 3 ? (
                                <div className="flex flex-col gap-6">
                                    <div>
                                        <PhotoUploader photos={photos} setPhotos={setPhotos} maxPhotos={MAX_PHOTOS} freeLimit={FREE_PHOTO_LIMIT} />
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
                                        onGoToDate={goToDate}
                                        onEvent={(event) => track(event)}
                                    />

                                    <section aria-labelledby="gets-title" className="rounded-card border border-line bg-surface px-4 pt-4 sm:px-5">
                                        <h4 id="gets-title" className="text-[15px] font-semibold text-ink">
                                            What {name || 'they'} get{name ? 's' : ''}
                                        </h4>
                                        <ul className="mt-1 divide-y divide-line">
                                            <GetsRow icon={Cake} kind="free">Gift reveal, real candles and confetti</GetsRow>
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
                                        onArmedClick={() => {
                                            armedSubmit.current = true;
                                        }}
                                    />
                                )}
                            </div>
                            {step === 3 ? (
                                <p className="text-center text-xs leading-4 text-muted lg:mt-2 lg:text-sm">Free · no signup · upgrade any time</p>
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
