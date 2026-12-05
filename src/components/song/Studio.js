'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import BriefForm from './BriefForm';
import LyricsSheet, { Writing } from './LyricsSheet';
import RecordSheet from './RecordSheet';
import Booth from './Booth';
import Reveal from './Reveal';
import Vinyl from './Vinyl';
import { readEditToken, useSongApi } from './useSongApi';
import { useSongCheckout } from './useSongCheckout';
import { usePrice } from '@/hooks/usePrice';
import { DEFAULT_LANG, errorText, fmt, getCopy, isStudioLang } from '@/lib/songs/copy';
import { track } from '@/lib/track';
import './song.css';

const PATH = '/songs/studio';
const LANG_KEY = 'bgen_song_ui_lang';
const SAVE_DEBOUNCE_MS = 1400;
const POLL_FIRST_MS = 1500;
const POLL_FAST_MS = 3000;
const POLL_SLOW_MS = 6000;
const POLL_FAST_FOR_MS = 60 * 1000;
const POLL_GIVE_UP_MS = 10 * 60 * 1000;
const SOURCES = ['create', 'dock', 'landing'];
const TRANSIENT = ['network', 'rate_limited', 'server_error', 'lyrics_busy'];

const noopSubscribe = () => () => { };

// The page language (English or Hindi), kept on this phone and shared by every Studio on the page.
const langListeners = new Set();
function readLang() {
    try {
        const stored = window.localStorage.getItem(LANG_KEY);
        return isStudioLang(stored) ? stored : DEFAULT_LANG;
    } catch {
        return DEFAULT_LANG;
    }
}
function subscribeLang(onChange) {
    langListeners.add(onChange);
    window.addEventListener('storage', onChange);
    return () => {
        langListeners.delete(onChange);
        window.removeEventListener('storage', onChange);
    };
}
function writeLang(value) {
    try {
        window.localStorage.setItem(LANG_KEY, value);
    } catch { }
    langListeners.forEach((fn) => fn());
}

const emailKey = (songId) => `bgen_song_email_${songId}`;
function readEmailGiven(songId) {
    try {
        return window.localStorage.getItem(emailKey(songId)) === '1';
    } catch {
        return false;
    }
}

const isWaiting = (take) => take.status === 'queued' || take.status === 'rendering';
const inFlightOf = (song) => !!song && song.takes.some(isWaiting);
const readyOf = (song) => (song ? song.takes.filter((t) => t.status === 'ready') : []);

/** Which screen the song is on. Pure: the same song and flags always show the same screen. */
function deriveView({ song, editBrief, retake, removed, awaitingPaid }) {
    if (removed) return 'removed';
    if (!song) return 'brief';
    if (song.status === 'draft') {
        if (awaitingPaid) return 'booth';
        return editBrief || !song.lyrics ? 'brief' : 'lyrics';
    }
    if (inFlightOf(song)) return 'booth';
    if (retake) return 'lyrics';
    return readyOf(song).length ? 'reveal' : 'booth';
}

/** Where in the lyrics a refusal points: { lines: Set('<section>:<line>'), codes: string[], whole: string } */
function problemsFrom(result, doc, copy) {
    const out = { lines: new Set(), codes: [], whole: '' };
    if (result.code === 'invalid_lyrics') {
        const list = Array.isArray(result.data?.errors) ? result.data.errors : [];
        for (const e of list) {
            if (Number.isInteger(e.section) && Number.isInteger(e.line)) out.lines.add(`${e.section}:${e.line}`);
            if (e.code && !out.codes.includes(e.code)) out.codes.push(e.code);
        }
        if (!out.codes.length) out.whole = copy.errors.invalid_lyrics;
    } else if (result.code === 'lyrics_rejected') {
        if (result.data?.verdict === 'contact_info') out.codes.push('contact_info');
        const flat = Number(result.data?.line) || 0;
        if (flat > 0) {
            let seen = 0;
            doc?.sections?.forEach((section, si) => section.lines.forEach((_, li) => {
                seen += 1;
                if (seen === flat) out.lines.add(`${si}:${li}`);
            }));
            out.whole = result.data?.verdict === 'contact_info' ? '' : copy.lyrics.rejected;
        } else {
            out.whole = result.data?.verdict === 'contact_info' ? '' : copy.lyrics.rejectedWhole;
        }
    }
    return out;
}

const NO_PROBLEMS = { lines: new Set(), codes: [], whole: '' };

function Gate({ title, body, children }) {
    return (
        <div className="sg-gate" data-song-gate="">
            <Vinyl size={120} playing={false} />
            <h2 className="sg-q-title sg-center" tabIndex={-1}>{title}</h2>
            {body ? <p className="sg-q-hint sg-center">{body}</p> : null}
            {children ? <div className="sg-gate-actions">{children}</div> : null}
        </div>
    );
}

/**
 * Studio({ cardId, from })
 *
 * The whole "Their song" flow for one card, at /songs/studio/<cardId>:
 * brief (5 questions) → lyrics (edit, rewrite, change the sound) → record
 * (pay) → booth → reveal (play, sing along, download, status video, take 2,
 * delete). Which screen shows is a pure function of the song (deriveView), so a
 * reload, a second tab or a payment that lands late all end up in the right
 * place. The owner is whoever holds this card's edit token in localStorage
 * (bgen_edit_token_<cardId>); without it the studio says to open the card on
 * the phone it was made on.
 *   cardId  the card's id
 *   from    'create' | 'dock' | 'landing' (an analytics label only)
 * Edits to the lyrics and the sound save by themselves 1.4 s after the last
 * change (one request for a burst: the API allows 6 writes a minute) and
 * always before a rewrite, a recording or a payment.
 * Test hooks: data-song-studio, data-song-view (brief | lyrics | booth |
 * reveal | removed), and the data-song-* attributes of each screen.
 */
export default function Studio({ cardId, from = '' }) {
    const lang = useSyncExternalStore(subscribeLang, readLang, () => DEFAULT_LANG);
    const copy = useMemo(() => getCopy(lang), [lang]);
    const api = useSongApi(cardId);
    const { region, setRegion, price } = usePrice();
    const priceLabel = price('song')?.label || '';

    const hasToken = useSyncExternalStore(noopSubscribe, () => !!readEditToken(cardId), () => null);
    const [boot, setBoot] = useState('loading');
    const [bootEpoch, setBootEpoch] = useState(0);
    const [data, setData] = useState(null);
    const song = data?.song || null;
    const songId = song?.id || '';

    const [editBrief, setEditBrief] = useState(false);
    const [retake, setRetake] = useState(false);
    const [removed, setRemoved] = useState(false);
    const [awaitingPaid, setAwaitingPaid] = useState(false);
    const [writing, setWriting] = useState(false);
    const [recordOpen, setRecordOpen] = useState(false);
    const [notice, setNotice] = useState('');
    const [payNotice, setPayNotice] = useState('');
    const [problems, setProblems] = useState(NO_PROBLEMS);
    const [saveState, setSaveState] = useState('idle');
    const [handEdited, setHandEdited] = useState(false);
    const [edits, setEdits] = useState({ doc: null, style: null });
    const [consentPick, setConsentPick] = useState(null);
    const [consentError, setConsentError] = useState(false);
    const [email, setEmail] = useState('');
    const [starting, setStarting] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [gaveUp, setGaveUp] = useState(false);
    const [pollEpoch, setPollEpoch] = useState(0);

    const mainRef = useRef(null);
    const pendingRef = useRef({ doc: null, style: null });
    const saveTimer = useRef(0);
    const savingRef = useRef(false);
    const songRef = useRef(song);
    const flushRef = useRef(null);
    useEffect(() => {
        songRef.current = song;
    });

    const patchSong = useCallback((next) => setData((d) => (d ? { ...d, song: next } : d)), []);

    const checkout = useSongCheckout({
        cardId,
        songId,
        region,
        getContact: () => ({ email }),
        onPaid: () => {
            setRecordOpen(false);
            setAwaitingPaid(true);
            setGaveUp(false);
            api.poll(songRef.current?.id).then((r) => {
                if (r.ok) patchSong(r.data.song);
            });
        },
    });

    // --- boot -------------------------------------------------------------
    useEffect(() => {
        if (hasToken !== true) return undefined;
        const controller = new AbortController();
        (async () => {
            const r = await api.load(controller.signal);
            if (r.code === 'aborted') return;
            if (r.ok) {
                const { song: s, card, languages, limits, availability } = r.data;
                setData({ song: s, card, languages, limits, availability });
                setBoot('ready');
            } else if (r.code === 'off') {
                setBoot('off');
            } else if (r.code === 'not_owner' || r.code === 'not_found') {
                setBoot('forbidden');
            } else {
                setBoot('error');
            }
        })();
        return () => controller.abort();
    }, [hasToken, api, bootEpoch]);

    useEffect(() => {
        track('song_studio_open', { path: PATH, cardId, ...(SOURCES.includes(from) ? { label: from } : {}) });
    }, [cardId, from]);

    // --- the screen -------------------------------------------------------
    let view = 'loading';
    if (hasToken === false) view = 'forbidden';
    else if (hasToken === true) view = boot === 'ready' ? deriveView({ song, editBrief, retake, removed, awaitingPaid }) : boot;

    useEffect(() => {
        window.scrollTo(0, 0);
        mainRef.current?.querySelector('h2[tabindex="-1"]')?.focus({ preventScroll: true });
    }, [view]);

    // --- polling: a take being recorded, a payment landing, take 1 reaching the card ----
    const inFlight = inFlightOf(song);
    const publishLag = !!song && song.status === 'paid' && !song.publishedTakeId && readyOf(song).length > 0;
    const pollActive = boot === 'ready' && !!song && !removed && (
        song.status === 'paid'
            ? inFlight || publishLag || !song.takes.length
            : awaitingPaid || checkout.state === 'pending' || checkout.state === 'stuck'
    );
    useEffect(() => {
        if (!pollActive) return undefined;
        const controller = new AbortController();
        const startedAt = Date.now();
        let timer = 0;
        const loop = async () => {
            const r = await api.poll(songId, controller.signal);
            if (controller.signal.aborted) return;
            if (r.ok) patchSong(r.data.song);
            const elapsed = Date.now() - startedAt;
            if (elapsed > POLL_GIVE_UP_MS) {
                setGaveUp(true);
                return;
            }
            timer = window.setTimeout(loop, elapsed < POLL_FAST_FOR_MS ? POLL_FAST_MS : POLL_SLOW_MS);
        };
        timer = window.setTimeout(loop, POLL_FIRST_MS);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [pollActive, api, songId, patchSong, pollEpoch]);

    const checkAgain = () => {
        setGaveUp(false);
        setPollEpoch((n) => n + 1);
    };

    // --- autosave of the owner's own edits ----------------------------------
    const flush = async () => {
        window.clearTimeout(saveTimer.current);
        if (savingRef.current) return true;
        const sent = pendingRef.current;
        if (!sent.doc && !sent.style) return true;
        const current = songRef.current;
        if (!current) return true;
        pendingRef.current = { doc: null, style: null };
        savingRef.current = true;
        setSaveState('saving');
        const body = {};
        if (sent.doc) body.lyrics = sent.doc;
        if (sent.style) body.style = sent.style;
        const r = await api.save(current.id, body);
        savingRef.current = false;
        const newer = pendingRef.current;
        if (r.ok) {
            patchSong(r.data.song);
            setEdits({ doc: newer.doc, style: newer.style });
            setProblems(NO_PROBLEMS);
            if (sent.doc) {
                setHandEdited(true);
                track('song_lyrics_edited', { path: PATH, cardId });
            }
            if (newer.doc || newer.style) {
                saveTimer.current = window.setTimeout(() => flushRef.current?.(), SAVE_DEBOUNCE_MS);
                setSaveState('saving');
            } else {
                setSaveState('saved');
            }
            return true;
        }
        // Keep what was typed: a retry (or the next edit) sends it again.
        pendingRef.current = {
            doc: newer.doc || sent.doc,
            style: sent.style || newer.style ? { ...(sent.style || {}), ...(newer.style || {}) } : null,
        };
        if (r.code === 'invalid_lyrics' || r.code === 'lyrics_rejected') {
            setProblems(problemsFrom(r, sent.doc, copy));
            setSaveState('invalid');
        } else {
            setSaveState('error');
            if (!TRANSIENT.includes(r.code)) setNotice(errorText(copy, r.code, r.error));
        }
        return false;
    };

    useEffect(() => {
        flushRef.current = flush;
    });
    useEffect(() => () => window.clearTimeout(saveTimer.current), []);

    const scheduleSave = () => {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => flushRef.current?.(), SAVE_DEBOUNCE_MS);
    };

    const changeDoc = (doc) => {
        pendingRef.current = { ...pendingRef.current, doc };
        setEdits((e) => ({ ...e, doc }));
        setProblems(NO_PROBLEMS);
        setNotice('');
        setSaveState('idle');
        scheduleSave();
    };

    const changeStyle = (patch) => {
        const style = { ...(pendingRef.current.style || {}), ...patch };
        pendingRef.current = { ...pendingRef.current, style };
        setEdits((e) => ({ ...e, style }));
        setSaveState('idle');
        scheduleSave();
    };

    const resetEdits = () => {
        window.clearTimeout(saveTimer.current);
        pendingRef.current = { doc: null, style: null };
        setEdits({ doc: null, style: null });
        setProblems(NO_PROBLEMS);
        setSaveState('idle');
    };

    // --- actions ------------------------------------------------------------
    const submitBrief = async (brief) => {
        setNotice('');
        setWriting(true);
        const r = await api.createDraft(brief);
        setWriting(false);
        if (r.ok) {
            resetEdits();
            patchSong(r.data.song);
            setEditBrief(false);
            setHandEdited(false);
            track('song_lyrics_written', { path: PATH, cardId, label: 'brief' });
            return { ok: true };
        }
        if (r.code === 'invalid_brief' && r.data?.errors) return { ok: false, errors: r.data.errors };
        setNotice(errorText(copy, r.code, r.error));
        return { ok: false };
    };

    const rewrite = async (nudge) => {
        setNotice('');
        resetEdits();
        setWriting(true);
        const r = await api.rewrite(songId, nudge);
        setWriting(false);
        if (r.ok) {
            patchSong(r.data.song);
            setHandEdited(false);
            track('song_lyrics_written', { path: PATH, cardId, label: 'rewrite' });
            return;
        }
        setNotice(errorText(copy, r.code, r.error));
    };

    const startTake = async () => {
        setNotice('');
        setStarting(true);
        const r = await api.startTake(songId);
        setStarting(false);
        if (r.ok) {
            patchSong(r.data.song);
            setRetake(false);
            setGaveUp(false);
            track('song_take_started', { path: PATH, cardId });
            return;
        }
        setNotice(errorText(copy, r.code, r.error));
    };

    const onRecord = async () => {
        setNotice('');
        const saved = await flush();
        if (!saved) return;
        if (retake) {
            await startTake();
            return;
        }
        setPayNotice('');
        setConsentError(false);
        setRecordOpen(true);
    };

    // A paid song ends the wait for the payment to land.
    useEffect(() => {
        if (song?.status === 'paid' && awaitingPaid) {
            const raf = window.requestAnimationFrame(() => setAwaitingPaid(false));
            return () => window.cancelAnimationFrame(raf);
        }
        return undefined;
    }, [song?.status, awaitingPaid]);

    const consent = consentPick ?? !!song?.consent;

    const pay = async () => {
        if (!consent) {
            setConsentError(true);
            return;
        }
        setConsentError(false);
        setPayNotice('');
        if (!song.consent) {
            const r = await api.save(songId, { consent: true });
            if (!r.ok) {
                setPayNotice(errorText(copy, r.code, r.error));
                return;
            }
            patchSong(r.data.song);
        }
        if (email.trim()) {
            try {
                window.localStorage.setItem(emailKey(songId), '1');
            } catch { }
        }
        checkout.start();
    };

    const publish = async (takeId) => {
        setNotice('');
        setPublishing(true);
        const r = await api.publish(songId, takeId);
        setPublishing(false);
        if (r.ok) {
            patchSong(r.data.song);
            track('song_take_published', { path: PATH, cardId });
            return;
        }
        setNotice(errorText(copy, r.code, r.error));
    };

    const remove = async () => {
        setNotice('');
        setRemoving(true);
        const r = await api.remove(songId);
        setRemoving(false);
        if (r.ok) {
            resetEdits();
            setRemoved(true);
            setData((d) => (d ? { ...d, song: null } : d));
            track('song_deleted', { path: PATH, cardId });
            return;
        }
        setNotice(errorText(copy, r.code, r.error));
    };

    const onTrack = (event) => track(event, { path: PATH, cardId });

    // --- what the screens show ---------------------------------------------
    const shown = useMemo(() => {
        if (!song) return null;
        const brief = edits.style ? { ...song.brief, ...edits.style } : song.brief;
        return { song: { ...song, brief }, doc: edits.doc || song.lyrics };
    }, [song, edits]);

    const card = data?.card;
    const name = shown?.doc?.nameInLyrics || song?.brief?.name || card?.recipientName || '';
    const readyTakes = readyOf(song);
    const latestTake = song?.takes.length ? song.takes[song.takes.length - 1] : null;
    const boothTake = song?.takes.length
        ? [...song.takes].reverse().find((t) => isWaiting(t)) || (latestTake?.status === 'failed' ? latestTake : null)
        : null;
    const previousTake = boothTake && readyTakes.length ? readyTakes[readyTakes.length - 1] : null;

    const availability = data?.availability;
    const unavailable = !availability || availability.ok !== false || retake ? '' : (
        availability.reason === 'fully_booked' ? `${copy.gate.bookedTitle}. ${copy.gate.bookedBody}`
            : availability.reason === 'paused' ? `${copy.gate.pausedTitle}. ${copy.gate.pausedBody}`
                : copy.gate.unavailableBody
    );

    const revealNotice = notice || (latestTake?.status === 'failed' ? `${copy.booth.failedTitle}. ${copy.booth.failedBody}` : '');
    const recordLabel = retake
        ? fmt(copy.lyrics.retakeCta, { n: readyTakes.length + 1 })
        : fmt(copy.lyrics.recordCta, { name, price: priceLabel });
    const minor = Number.isInteger(song?.brief?.age) && song.brief.age < 18;

    return (
        <div className="sg-root sg-studio" lang={lang === 'hi' ? 'hi' : undefined} data-song-studio="" data-song-view={view}>
            <header className="sg-topbar">
                <Link
                    href={`/b/${cardId}`}
                    className="sg-topbar-back"
                    aria-label={name ? fmt(copy.cardLinkAria, { name }) : copy.cardLink}
                >
                    <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span>{copy.cardLink}</span>
                </Link>
                <p className="sg-topbar-brand">{copy.brand}</p>
                <div className="sg-langswitch" role="group" aria-label={copy.langLabel}>
                    <button type="button" aria-pressed={lang === 'en'} onClick={() => writeLang('en')} lang="en">EN</button>
                    <button type="button" aria-pressed={lang === 'hi'} onClick={() => writeLang('hi')} lang="hi">हिंदी</button>
                </div>
            </header>

            <main id="main" ref={mainRef} className="sg-main" inert={writing ? true : undefined}>
                {view === 'loading' ? (
                    <Gate title={copy.gate.loading}>
                        <LoaderCircle size={22} strokeWidth={2} aria-hidden="true" className="sg-spin" />
                    </Gate>
                ) : null}

                {view === 'forbidden' ? (
                    <Gate title={copy.gate.noTokenTitle} body={copy.gate.noTokenBody}>
                        <Link href="/contact" className="sg-btn sg-btn-quiet">{copy.gate.support}</Link>
                    </Gate>
                ) : null}

                {view === 'off' ? (
                    <Gate title={copy.gate.offTitle} body={copy.gate.offBody}>
                        <Link href={`/b/${cardId}`} className="sg-btn sg-btn-quiet">{copy.cardLink}</Link>
                    </Gate>
                ) : null}

                {view === 'error' ? (
                    <Gate title={copy.gate.errorTitle} body={copy.gate.errorBody}>
                        <button
                            type="button"
                            className="sg-btn sg-btn-primary"
                            onClick={() => {
                                setBoot('loading');
                                setBootEpoch((n) => n + 1);
                            }}
                        >
                            {copy.tryAgain}
                        </button>
                    </Gate>
                ) : null}

                {boot === 'ready' && view !== 'removed' && notice && view !== 'reveal' ? (
                    <p className="sg-banner sg-banner-warn" role="alert">{notice}</p>
                ) : null}

                {view === 'brief' ? (
                    <BriefForm
                        key={editBrief ? 'edit' : 'new'}
                        copy={copy}
                        card={card}
                        initial={song?.brief || null}
                        languages={data.languages}
                        editing={!!song?.lyrics}
                        draftsLeft={song?.draftsLeft ?? 0}
                        onSubmit={submitBrief}
                        onCancel={song?.lyrics ? () => setEditBrief(false) : undefined}
                    />
                ) : null}

                {view === 'lyrics' && shown ? (
                    <LyricsSheet
                        copy={copy}
                        song={shown.song}
                        doc={shown.doc}
                        retake={retake}
                        takeNumber={readyTakes.length + 1}
                        unavailable={unavailable}
                        saveState={starting ? 'saving' : saveState}
                        problems={problems}
                        handEdited={handEdited || !!edits.doc}
                        recordLabel={recordLabel}
                        onChangeDoc={changeDoc}
                        onChangeStyle={changeStyle}
                        onRetrySave={flush}
                        onRewrite={rewrite}
                        onEditDetails={async () => {
                            if (await flush()) setEditBrief(true);
                        }}
                        onRecord={onRecord}
                        onBack={async () => {
                            if (await flush()) setRetake(false);
                        }}
                    />
                ) : null}

                {view === 'booth' ? (
                    <Booth
                        key={boothTake?.id || 'pending'}
                        copy={copy}
                        name={name}
                        take={boothTake}
                        previous={previousTake}
                        emailGiven={readEmailGiven(songId)}
                        gaveUp={gaveUp}
                        starting={starting}
                        onCheck={checkAgain}
                        onRecordAgain={startTake}
                    />
                ) : null}

                {view === 'reveal' ? (
                    <Reveal
                        copy={copy}
                        name={name}
                        from={card?.senderName || ''}
                        cardId={cardId}
                        song={song}
                        publishedId={song.publishedTakeId}
                        publishing={publishing}
                        removing={removing}
                        notice={revealNotice}
                        onPublish={publish}
                        onRetake={() => {
                            resetEdits();
                            setNotice('');
                            setRetake(true);
                        }}
                        onRemove={remove}
                        onTrack={onTrack}
                    />
                ) : null}

                {view === 'removed' ? (
                    <Gate title={copy.reveal.removed}>
                        <Link href={`/b/${cardId}`} className="sg-btn sg-btn-primary">{copy.cardLink}</Link>
                    </Gate>
                ) : null}
            </main>

            {writing ? <Writing copy={copy} name={name || card?.recipientName || ''} /> : null}

            {song && song.status === 'draft' ? (
                <RecordSheet
                    copy={copy}
                    open={recordOpen}
                    onClose={() => setRecordOpen(false)}
                    name={name}
                    minor={minor}
                    priceLabel={priceLabel}
                    region={region}
                    onRegion={setRegion}
                    checkout={checkout}
                    consent={consent}
                    onConsent={(value) => {
                        setConsentPick(value);
                        setConsentError(false);
                    }}
                    consentError={consentError}
                    email={email}
                    onEmail={setEmail}
                    onPay={pay}
                    notice={payNotice}
                />
            ) : null}
        </div>
    );
}

export { Studio };
