'use client';

import { useRef, useState } from 'react';
import {
    AlertCircle,
    ArrowDown,
    Check,
    ChevronDown,
    Clapperboard,
    ImagePlus,
    Link2,
    Loader2,
    Lock,
    Play,
    Plus,
    RefreshCw,
    ScrollText,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import Segmented from '@/components/ui/Segmented';
import { fill } from './occasions';
import { PTHEMES } from './looks';
import { RELATIONSHIPS, getTone, getRelationshipQuotes } from './relationships';
import { TRACKS, PREMIUM_TRACKS } from '@/lib/music';
import { compressAndNormalizeImage } from '@/lib/imageUtils';

export const EMPTY_CUSTOM = {
    letter: '',
    reasons: [
        { t: '', d: '' },
        { t: '', d: '' },
        { t: '', d: '' },
    ],
    vows: ['', '', ''],
};

export const MAX_REASONS = 6;
const LIMITS = { letter: 800, title: 40, line: 140, vow: 140 };
const PHOTO_MAX = 25 * 1024 * 1024;
const I = { strokeWidth: 1.75, 'aria-hidden': true };

const linkBtn =
    'press inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-velvet-muted underline decoration-velvet-muted/50 underline-offset-4 transition-colors hover:text-velvet-ink';
const ghostBtn =
    'press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-velvet-ink/50 px-5 text-[15px] font-semibold text-velvet-ink transition-colors duration-160 hover:bg-velvet-ink/10 disabled:opacity-50';

function Step({ n, title, hint, action, children }) {
    return (
        <div className="rounded-card border border-velvet-line bg-velvet-2/70 p-5 sm:p-7">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="flex items-baseline gap-2.5 font-display text-xl font-semibold text-velvet-ink">
                        <span className="font-sans text-sm font-semibold tabular-nums text-gold-300" aria-hidden="true">
                            {typeof n === 'number' ? String(n).padStart(2, '0') : n}
                        </span>
                        {title}
                    </h3>
                    {hint ? <p className="mt-1 text-sm leading-relaxed text-velvet-muted">{hint}</p> : null}
                </div>
                {action}
            </div>
            <div className="mt-4 space-y-3">{children}</div>
        </div>
    );
}

function ErrorRow({ message, onDismiss, label = 'Dismiss error' }) {
    if (!message) return null;
    return (
        <div role="alert" className="flex items-start justify-between gap-2 rounded-xl border border-danger/50 bg-danger/10 px-3.5 py-2.5 text-sm text-[#fecaca]">
            <span className="flex items-start gap-2">
                <AlertCircle size={16} {...I} className="mt-0.5 shrink-0" />
                {message}
            </span>
            <button type="button" onClick={onDismiss} className="-m-1 grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-white/10" aria-label={label}>
                <X size={16} {...I} />
            </button>
        </div>
    );
}

/**
 * "Make it yours": the giver's editor. Names, who they are to you, a photo,
 * the album, the words, the reasons and promises, the look and the sound.
 * Both first experiences (Cinema / Keepsake) carry the same content: the
 * mode only changes what opens first.
 */
export default function CustomizePanel({
    deck,
    to,
    value,
    onChange,
    ptheme,
    onPThemeChange,
    music,
    onMusicChange,
    rel,
    onRelChange,
    toName,
    fromName,
    ageInput,
    onToChange,
    onFromChange,
    onAgeChange,
    showContinue,
    onContinue,
    musicUrl,
    musicName,
    onCustomMusicChange,
    mode = 'cinema',
    onModeChange,
    photoUrl = null,
    onPhotoChange,
    photos = [],
    onPhotosChange,
    instantQuote = '',
    onInstantQuoteChange,
    onWatchCinema = null,
    // New, optional: the recipient name is bound to the unlock once paid.
    lockTo = false,
    // Checkout asked for this missing name: 'to' | 'from' | null.
    namesNudge = null,
}) {
    const [filled, setFilled] = useState(null);
    const [uploadingMusic, setUploadingMusic] = useState(false);
    const [musicError, setMusicError] = useState('');
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    const [photoError, setPhotoError] = useState('');
    const [uploadingAlbum, setUploadingAlbum] = useState(false);
    const [albumError, setAlbumError] = useState('');
    const hasExtras =
        (value?.reasons || []).some((r) => (r?.t || '').trim() || (r?.d || '').trim()) || (value?.vows || []).some((v) => (v || '').trim());
    const [extrasOpen, setExtrasOpen] = useState(hasExtras);
    const musicInputRef = useRef(null);
    const photoInputRef = useRef(null);
    const albumInputRef = useRef(null);
    const tone = getTone(rel);
    const quickQuotes = getRelationshipQuotes(rel);
    const who = String(toName || '').trim() || to || 'them';
    const whose = who === 'them' ? 'their' : `${who}’s`;
    // Track names keep "Birthday" only where it belongs.
    const trackName = (name) => (deck.id === 'birthday' ? name : String(name || '').replace(/\s+Birthday$/i, ''));
    const toneWords = tone.id === 'romantic' ? deck.label.toLowerCase() : tone.id;

    const flash = (key) => {
        setFilled(key);
        setTimeout(() => setFilled(null), 2200);
    };

    const handleAudioUpload = async (e) => {
        setMusicError('');
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        if (file.size > 8 * 1024 * 1024) {
            setMusicError(`That song is ${(file.size / (1024 * 1024)).toFixed(1)}MB. Please choose one under 8MB.`);
            return;
        }
        const isAudio = file.type.startsWith('audio/') || /\.(mp3|m4a|wav|aac|ogg|webm)$/i.test(file.name);
        if (!isAudio) {
            setMusicError('Please choose an audio file (MP3, M4A, WAV, AAC or OGG).');
            return;
        }
        setUploadingMusic(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('kind', 'music');
            const res = await fetch('/api/upload', { method: 'POST', body: fd });
            const data = await res.json();
            if (data.success) {
                const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 40);
                onCustomMusicChange?.({ url: data.url, name: cleanName });
                onMusicChange('custom');
            } else {
                setMusicError(data.error || 'Could not upload that song. Please try again.');
            }
        } catch {
            setMusicError('The connection dropped while uploading. Please try again.');
        } finally {
            setUploadingMusic(false);
        }
    };

    const handlePhotoUpload = async (e) => {
        setPhotoError('');
        const rawFile = e.target.files?.[0];
        if (!rawFile) return;
        e.target.value = '';
        if (rawFile.size > PHOTO_MAX) {
            setPhotoError(`That photo is ${(rawFile.size / (1024 * 1024)).toFixed(1)}MB. Photos up to 25MB work.`);
            return;
        }
        setUploadingPhoto(true);
        try {
            const compressed = await compressAndNormalizeImage(rawFile);
            const fd = new FormData();
            fd.append('file', compressed);
            // universe/: never swept by the cleanup cron's photos/ pass.
            fd.append('kind', 'universe');
            const res = await fetch('/api/upload', { method: 'POST', body: fd });
            const data = await res.json();
            if (data.success) onPhotoChange?.(data.url);
            else setPhotoError(data.error || 'Could not upload that photo. Please try again.');
        } catch (err) {
            setPhotoError(err?.message || 'Could not upload that photo. Please try again.');
        } finally {
            setUploadingPhoto(false);
        }
    };

    const handleAlbumUpload = async (e) => {
        setAlbumError('');
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (!files.length) return;
        const existing = photos || [];
        const room = 12 - existing.length;
        if (room <= 0) {
            setAlbumError('The album already has 12 photos. Remove one to add another.');
            return;
        }
        const oversized = files.filter((f) => f.size > PHOTO_MAX);
        const batch = files.filter((f) => f.size <= PHOTO_MAX).slice(0, room);
        if (!batch.length) {
            setAlbumError('Those photos are over 25MB each. Please choose smaller ones.');
            return;
        }
        if (oversized.length) setAlbumError(`${oversized.length} photo${oversized.length > 1 ? 's were' : ' was'} skipped for being over 25MB.`);
        setUploadingAlbum(true);
        try {
            const uploaded = [];
            for (const raw of batch) {
                try {
                    const compressed = await compressAndNormalizeImage(raw);
                    const fd = new FormData();
                    fd.append('file', compressed);
                    fd.append('kind', 'universe');
                    const res = await fetch('/api/upload', { method: 'POST', body: fd });
                    const data = await res.json();
                    if (data.success && data.url) uploaded.push(data.url);
                } catch {
                    // One bad photo never sinks the batch.
                }
            }
            if (uploaded.length) onPhotosChange?.([...existing, ...uploaded].slice(0, 12));
            else if (!oversized.length) setAlbumError('Could not upload those photos. Please try again.');
        } catch {
            setAlbumError('The connection dropped while uploading. Please try again.');
        } finally {
            setUploadingAlbum(false);
        }
    };

    const removeAlbumPhoto = (index) => {
        setAlbumError('');
        onPhotosChange?.((photos || []).filter((_, j) => j !== index));
    };

    const set = (patch) => onChange({ ...value, ...patch });
    const setLetter = (text) => {
        set({ letter: text });
        onInstantQuoteChange?.(text);
    };
    const setReason = (i, patch) => set({ reasons: value.reasons.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
    const addReason = () => {
        if (value.reasons.length >= MAX_REASONS) return;
        set({ reasons: [...value.reasons, { t: '', d: '' }] });
    };
    const removeReason = (i) => set({ reasons: value.reasons.filter((_, j) => j !== i) });
    const setVow = (i, v) => set({ vows: value.vows.map((x, j) => (j === i ? v : x)) });

    const applyQuote = (q) => {
        setLetter(q);
        flash('letter');
    };
    const useLetterTemplate = () => {
        setLetter((tone.letterMid || deck.letterMid).slice(0, LIMITS.letter));
        flash('letter');
    };
    const useReasonsTemplate = () => {
        const n = Math.max(3, Math.min(MAX_REASONS, value.reasons.length));
        set({ reasons: deck.reasons.slice(0, n).map((r) => ({ t: r.t.slice(0, LIMITS.title), d: fill(r.d, { to: who }).slice(0, LIMITS.line) })) });
        flash('reasons');
    };
    const useVowsTemplate = () => {
        set({ vows: (tone.vows || deck.vows).map((v) => v.slice(0, LIMITS.vow)) });
        flash('vows');
    };

    const reasonsStep = (n) => (
        <Step
            n={n}
            title={`Up to ${MAX_REASONS} reasons`}
            hint="One line each. They become the cards in “Why you mean so much”."
            action={
                <button type="button" onClick={useReasonsTemplate} className={linkBtn}>
                    {filled === 'reasons' ? 'Filled' : `Use ${toneWords} words`}
                </button>
            }
        >
            {value.reasons.map((r, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[170px_1fr_auto]">
                    <input
                        value={r.t}
                        maxLength={LIMITS.title}
                        onChange={(e) => setReason(i, { t: e.target.value })}
                        placeholder={['Always there for me', 'That laugh', 'How you listen', 'Your patience', 'Our road trips', 'Just being you'][i] || 'A reason'}
                        aria-label={`Reason ${i + 1} title`}
                        className="prm-input"
                    />
                    <input
                        value={r.d}
                        maxLength={LIMITS.line}
                        onChange={(e) => setReason(i, { d: e.target.value })}
                        placeholder="A short line on why it matters"
                        aria-label={`Reason ${i + 1} story`}
                        className="prm-input"
                    />
                    {i >= 3 ? (
                        <button
                            type="button"
                            onClick={() => removeReason(i)}
                            className="grid h-[52px] w-full place-items-center rounded-xl border border-velvet-line text-velvet-muted hover:text-velvet-ink sm:w-[52px]"
                            aria-label={`Remove reason ${i + 1}`}
                        >
                            <Trash2 size={18} {...I} />
                        </button>
                    ) : (
                        <span className="hidden sm:block sm:w-[52px]" aria-hidden="true" />
                    )}
                </div>
            ))}
            {value.reasons.length < MAX_REASONS ? (
                <button type="button" onClick={addReason} className={ghostBtn}>
                    <Plus size={18} {...I} /> Add another
                    <span className="text-velvet-muted">({value.reasons.length} of {MAX_REASONS})</span>
                </button>
            ) : null}
        </Step>
    );

    const vowsStep = (n) => (
        <Step
            n={n}
            title="Three promises"
            hint="Small, real commitments they can hold you to."
            action={
                <button type="button" onClick={useVowsTemplate} className={linkBtn}>
                    {filled === 'vows' ? 'Filled' : `Use ${toneWords} words`}
                </button>
            }
        >
            {value.vows.map((v, i) => (
                <input
                    key={i}
                    value={v}
                    maxLength={LIMITS.vow}
                    onChange={(e) => setVow(i, e.target.value)}
                    placeholder={['I promise to always…', 'I promise to stand by you when…', 'I promise that no matter what…'][i]}
                    aria-label={`Promise ${i + 1}`}
                    className="prm-input"
                />
            ))}
        </Step>
    );

    // Step numbers come from one table, so the count and the labels agree.
    const keepsake = mode === 'keepsake';
    const STEP = keepsake
        ? { names: 1, who: 2, photo: 3, album: 4, words: 5, reasons: 6, vows: 7, look: 8 }
        : { names: 1, who: 2, photo: 3, album: 4, words: 5, look: 6 };
    const stepCount = keepsake ? 8 : 6;

    return (
        <section id="prm-customize" className="relative scroll-mt-14 px-5 py-20 sm:px-8 sm:py-28" aria-labelledby="prm-customize-title">
            <div className="mx-auto max-w-2xl">
                <div className="text-center">
                    <p className="eyebrow-velvet">Make it yours</p>
                    <h2 id="prm-customize-title" className="prm-serif mt-3 text-display-l font-semibold text-velvet-ink">
                        Our words are nice. <span className="block italic text-velvet-ink/80">Yours are better.</span>
                    </h2>
                    <p className="mx-auto mt-3 max-w-lg text-body-l text-velvet-muted">
                        {stepCount} short steps{keepsake ? '' : ', plus optional reasons and promises'}. Write it like you talk. Leave anything blank and our words fill in quietly.
                    </p>
                </div>

                <div className="mt-8 rounded-card border border-velvet-line bg-velvet-2/70 p-4 sm:p-5">
                    <p className="text-sm font-medium text-velvet-ink" id="prm-open-label">How it opens for {who}</p>
                    <Segmented
                        ariaLabel={`How it opens for ${who}`}
                        tone="velvet"
                        value={mode}
                        onChange={onModeChange}
                        className="mt-2.5"
                        options={[
                            { value: 'cinema', label: 'Film first', icon: Clapperboard },
                            { value: 'keepsake', label: 'Letter first', icon: ScrollText },
                        ]}
                    />
                    <p className="mt-2.5 text-sm leading-relaxed text-velvet-muted">
                        {mode === 'cinema'
                            ? 'Breaking the seal plays the film first. The letter, album and keepsake wait below.'
                            : 'Breaking the seal opens the letter and story first. The film is one tap away.'}
                    </p>
                    {onWatchCinema ? (
                        <button type="button" onClick={onWatchCinema} className={`${ghostBtn} mt-3 w-full sm:w-auto`}>
                            <Play size={16} {...I} />
                            {showContinue ? 'Preview the film' : 'Play the full film'}
                        </button>
                    ) : null}
                </div>

                <div className="mt-4 space-y-4">
                    <Step n={STEP.names} title="The names" hint="This appears everywhere, including the private link.">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label htmlFor="prm-to" className="prm-label text-velvet-ink">For</label>
                                <input
                                    id="prm-to"
                                    value={toName}
                                    maxLength={40}
                                    readOnly={lockTo}
                                    aria-describedby={lockTo ? 'prm-to-lock' : namesNudge === 'to' ? 'prm-to-nudge' : undefined}
                                    onChange={(e) => onToChange(e.target.value)}
                                    placeholder="Their name"
                                    autoComplete="off"
                                    className="prm-input"
                                />
                                {lockTo ? (
                                    <p id="prm-to-lock" className="mt-1.5 flex items-center gap-1.5 text-sm text-velvet-muted">
                                        <Lock size={14} {...I} /> Your unlock is made for {who}.
                                    </p>
                                ) : namesNudge === 'to' ? (
                                    <p id="prm-to-nudge" role="alert" className="mt-1.5 text-sm font-medium text-velvet-ink">
                                        Add their name to unlock. Your private link is made just for them.
                                    </p>
                                ) : null}
                            </div>
                            <div>
                                <label htmlFor="prm-from" className="prm-label text-velvet-ink">From</label>
                                <input
                                    id="prm-from"
                                    value={fromName}
                                    maxLength={60}
                                    onChange={(e) => onFromChange(e.target.value)}
                                    placeholder="Your name"
                                    autoComplete="off"
                                    aria-describedby={namesNudge === 'from' ? 'prm-from-nudge' : undefined}
                                    className="prm-input"
                                />
                                {namesNudge === 'from' ? (
                                    <p id="prm-from-nudge" role="alert" className="mt-1.5 text-sm font-medium text-velvet-ink">
                                        Sign it with your name, so they know it is from you.
                                    </p>
                                ) : null}
                            </div>
                        </div>
                        <div className="max-w-[200px]">
                            <label htmlFor="prm-age" className="prm-label text-velvet-ink">
                                Age or years <span className="font-normal text-velvet-muted">(optional)</span>
                            </label>
                            <input
                                id="prm-age"
                                value={ageInput}
                                inputMode="numeric"
                                onChange={(e) => onAgeChange(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                                placeholder="24"
                                autoComplete="off"
                                className="prm-input"
                            />
                        </div>
                    </Step>

                    <Step n={STEP.who} title="Who are they to you?" hint="The whole universe adjusts its manners. Romantic stays dreamy, family turns warm, friends get playful.">
                        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Who is this for">
                            {RELATIONSHIPS.map((r) => (
                                <button
                                    key={r.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={rel === r.id}
                                    onClick={() => onRelChange(rel === r.id ? '' : r.id)}
                                    className="prm-chip press"
                                >
                                    {rel === r.id ? <Check size={14} {...I} /> : null}
                                    {r.label}
                                </button>
                            ))}
                        </div>
                    </Step>

                    <Step
                        n={STEP.photo}
                        title="A photo of them"
                        hint={`The portrait at the top and in the film. No photo? ${whose} initials stand in, beautifully.`}
                        action={
                            photoUrl ? (
                                <button type="button" onClick={() => onPhotoChange?.(null)} className={linkBtn}>
                                    Remove
                                </button>
                            ) : null
                        }
                    >
                        {photoUrl ? (
                            <div className="flex items-center gap-4 rounded-2xl border border-velvet-line bg-velvet-3/60 p-3">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={photoUrl} alt={`Portrait of ${who}`} className="h-20 w-20 shrink-0 rounded-xl object-cover" />
                                <div className="min-w-0 flex-1">
                                    <p className="flex items-center gap-1.5 text-[15px] font-semibold text-velvet-ink">
                                        <Check size={16} {...I} /> Photo added
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => photoInputRef.current?.click()}
                                        disabled={uploadingPhoto}
                                        className={`${linkBtn} -ml-3`}
                                    >
                                        {uploadingPhoto ? <Loader2 size={16} {...I} className="animate-spin motion-reduce:animate-none" /> : <RefreshCw size={16} {...I} />}
                                        Change photo
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => photoInputRef.current?.click()}
                                disabled={uploadingPhoto}
                                className="flex min-h-[96px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-velvet-ink/30 bg-velvet-3/40 p-5 text-center transition-colors hover:border-velvet-ink/60"
                            >
                                {uploadingPhoto ? <Loader2 size={22} {...I} className="animate-spin text-velvet-ink motion-reduce:animate-none" /> : <Upload size={22} {...I} className="text-velvet-ink" />}
                                <span className="text-[15px] font-semibold text-velvet-ink">{uploadingPhoto ? 'Uploading your photo…' : `Add a photo of ${who}`}</span>
                                <span className="text-sm text-velvet-muted">JPG, PNG, HEIC and more. Photos up to 25MB, we shrink them</span>
                            </button>
                        )}
                        <input ref={photoInputRef} type="file" accept="image/*,.heic,.heif,.avif,.tiff,.tif" className="hidden" onChange={handlePhotoUpload} />
                        <ErrorRow message={photoError} onDismiss={() => setPhotoError('')} label="Dismiss photo error" />
                    </Step>

                    <Step
                        n={STEP.album}
                        title="The memory album"
                        hint={`Up to 12 photos. They become instant-film cards ${who} can flip through, one by one.`}
                        action={
                            (photos?.length || 0) > 0 && (photos?.length || 0) < 12 ? (
                                <button type="button" onClick={() => albumInputRef.current?.click()} disabled={uploadingAlbum} className={linkBtn}>
                                    <Plus size={16} {...I} /> Add
                                </button>
                            ) : null
                        }
                    >
                        {(photos?.length || 0) > 0 ? (
                            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                                {(photos || []).map((src, i) => (
                                    <div key={`${src}-${i}`} className="relative aspect-square overflow-hidden rounded-xl border border-velvet-line bg-velvet-3">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={src} alt={`Album photo ${i + 1}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                        <button
                                            type="button"
                                            onClick={() => removeAlbumPhoto(i)}
                                            className="absolute right-0 top-0 grid h-9 w-9 place-items-center"
                                            aria-label={`Remove album photo ${i + 1}`}
                                        >
                                            <span className="grid h-6 w-6 place-items-center rounded-full bg-[#120e0c]/80 text-velvet-ink">
                                                <X size={13} {...I} />
                                            </span>
                                        </button>
                                    </div>
                                ))}
                                {(photos?.length || 0) < 12 ? (
                                    <button
                                        type="button"
                                        onClick={() => albumInputRef.current?.click()}
                                        disabled={uploadingAlbum}
                                        className="grid aspect-square place-items-center rounded-xl border border-dashed border-velvet-ink/30 text-velvet-ink transition-colors hover:border-velvet-ink/60 disabled:opacity-50"
                                        aria-label="Add more album photos"
                                    >
                                        {uploadingAlbum ? <Loader2 size={18} {...I} className="animate-spin motion-reduce:animate-none" /> : <Plus size={18} {...I} />}
                                    </button>
                                ) : null}
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => albumInputRef.current?.click()}
                                disabled={uploadingAlbum}
                                className="flex min-h-[88px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-velvet-ink/30 bg-velvet-3/40 p-4 text-center transition-colors hover:border-velvet-ink/60"
                            >
                                {uploadingAlbum ? <Loader2 size={20} {...I} className="animate-spin text-velvet-ink motion-reduce:animate-none" /> : <ImagePlus size={20} {...I} className="text-velvet-ink" />}
                                <span className="text-[15px] font-semibold text-velvet-ink">{uploadingAlbum ? 'Uploading the album…' : 'Add album photos (optional)'}</span>
                                <span className="text-sm text-velvet-muted">Up to 12. Photos up to 25MB, we shrink them</span>
                            </button>
                        )}
                        <input ref={albumInputRef} type="file" accept="image/*,.heic,.heif,.avif,.tiff,.tif" multiple className="hidden" onChange={handleAlbumUpload} />
                        <ErrorRow message={albumError} onDismiss={() => setAlbumError('')} label="Dismiss album error" />
                    </Step>

                    {keepsake ? (
                        <Step
                            n={STEP.words}
                            title="Your letter"
                            hint="One honest paragraph. It becomes the centrepiece of the letter."
                            action={
                                <button type="button" onClick={useLetterTemplate} className={linkBtn}>
                                    {filled === 'letter' ? 'Filled' : `Use ${toneWords} words`}
                                </button>
                            }
                        >
                            <label htmlFor="prm-letter-text" className="sr-only">Your letter paragraph</label>
                            <textarea
                                id="prm-letter-text"
                                rows={5}
                                maxLength={LIMITS.letter}
                                value={value.letter}
                                onChange={(e) => setLetter(e.target.value)}
                                placeholder="A memory, what makes them special to you, or something you want them to always remember…"
                                className="prm-input leading-relaxed"
                            />
                            <p className="text-right text-sm tabular-nums text-velvet-muted">{value.letter.length}/{LIMITS.letter}</p>
                        </Step>
                    ) : (
                        <Step
                            n={STEP.words}
                            title="A line for the film"
                            hint="Tap a line to use it, or write your own. It is also the heart of the letter."
                            action={
                                <button type="button" onClick={useLetterTemplate} className={linkBtn}>
                                    {filled === 'letter' ? 'Filled' : 'Surprise me'}
                                </button>
                            }
                        >
                            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Ready-made lines">
                                {quickQuotes.map((quote) => {
                                    const on = value.letter === quote || instantQuote === quote;
                                    return (
                                        <button
                                            key={quote}
                                            type="button"
                                            role="radio"
                                            aria-checked={on}
                                            onClick={() => applyQuote(quote)}
                                            className={`prm-serif min-h-[44px] rounded-xl border p-3 text-left text-[15px] italic leading-snug transition-colors ${on ? 'border-gold-300/70 bg-gold-300/[0.07] text-velvet-ink' : 'border-velvet-line text-velvet-muted hover:text-velvet-ink'}`}
                                        >
                                            &ldquo;{quote}&rdquo;
                                        </button>
                                    );
                                })}
                            </div>
                            <label htmlFor="prm-instant-note" className="prm-label pt-1 text-velvet-ink">Or write your own</label>
                            <textarea
                                id="prm-instant-note"
                                rows={3}
                                maxLength={LIMITS.letter}
                                value={value.letter}
                                onChange={(e) => setLetter(e.target.value)}
                                placeholder="A memory, an inside joke, or the words you never say out loud…"
                                className="prm-input leading-relaxed"
                            />
                            <p className="text-right text-sm tabular-nums text-velvet-muted">{value.letter.length}/{LIMITS.letter}</p>
                        </Step>
                    )}

                    {keepsake ? (
                        <>
                            {reasonsStep(STEP.reasons)}
                            {vowsStep(STEP.vows)}
                        </>
                    ) : (
                        <div className="rounded-card border border-velvet-line">
                            <button
                                type="button"
                                onClick={() => setExtrasOpen((v) => !v)}
                                aria-expanded={extrasOpen}
                                aria-controls="prm-extras"
                                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 text-left"
                            >
                                <span>
                                    <span className="block text-[15px] font-semibold text-velvet-ink">Reasons and promises</span>
                                    <span className="block text-sm text-velvet-muted">Optional. Leave blank and our words fill in.</span>
                                </span>
                                <ChevronDown size={20} {...I} className={`shrink-0 text-velvet-muted transition-transform duration-240 ${extrasOpen ? 'rotate-180' : ''}`} />
                            </button>
                            <div id="prm-extras" hidden={!extrasOpen} className="space-y-4 px-2 pb-2 sm:px-3 sm:pb-3">
                                {reasonsStep('+')}
                                {vowsStep('+')}
                            </div>
                        </div>
                    )}

                    <Step n={STEP.look} title="The look and the sound" hint="The whole room repaints itself. Pick the one that feels like them.">
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5" role="radiogroup" aria-label="Look">
                            {PTHEMES.map((t) => {
                                const on = ptheme === t.id;
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={on}
                                        onClick={() => onPThemeChange(t.id)}
                                        className={`press rounded-2xl border p-2.5 text-left transition-colors ${on ? 'border-gold-300/80 bg-gold-300/[0.06]' : 'border-velvet-line hover:border-velvet-ink/40'}`}
                                    >
                                        <span className="mb-2 block h-12 rounded-xl" style={{ background: t.swatch }} aria-hidden="true" />
                                        <span className="flex items-center gap-1.5 text-sm font-medium text-velvet-ink">
                                            {on ? <Check size={14} {...I} /> : null}
                                            {t.label}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <p className="pt-3 text-[15px] font-semibold text-velvet-ink" id="prm-sound-label">The sound</p>
                        <p className="-mt-2 text-sm text-velvet-muted">Starts the moment they break the seal.</p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="prm-sound-label">
                            {[...PREMIUM_TRACKS, TRACKS.find((t) => t.id === 'off')].filter(Boolean).map((t) => {
                                const on = music === t.id;
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={on}
                                        onClick={() => onMusicChange(t.id)}
                                        className={`press min-h-[56px] rounded-2xl border px-4 py-2.5 text-left transition-colors ${on ? 'border-gold-300/80 bg-gold-300/[0.06]' : 'border-velvet-line hover:border-velvet-ink/40'}`}
                                    >
                                        <span className="flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                                            {trackName(t.name)}
                                            {on ? <Check size={16} {...I} className="ml-auto" /> : null}
                                        </span>
                                        {t.desc ? <span className="mt-0.5 block text-sm text-velvet-muted">{t.desc}</span> : null}
                                    </button>
                                );
                            })}

                            {musicUrl ? (
                                <div
                                    className={`col-span-1 flex flex-col justify-between gap-2.5 rounded-2xl border px-4 py-3 sm:col-span-2 sm:flex-row sm:items-center ${music === 'custom' ? 'border-gold-300/80 bg-gold-300/[0.06]' : 'border-velvet-line'}`}
                                >
                                    <button
                                        type="button"
                                        role="radio"
                                        aria-checked={music === 'custom'}
                                        onClick={() => onMusicChange('custom')}
                                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-left"
                                    >
                                        <span className="min-w-0">
                                            <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-velvet-ink">
                                                <span className="truncate">{musicName || 'Your song'}</span>
                                                {music === 'custom' ? <Check size={16} {...I} className="shrink-0" /> : null}
                                            </span>
                                            <span className="block text-sm text-velvet-muted">Uploaded from your device</span>
                                        </span>
                                    </button>
                                    <div className="flex shrink-0 items-center gap-1">
                                        <button type="button" onClick={() => musicInputRef.current?.click()} disabled={uploadingMusic} className={linkBtn}>
                                            <RefreshCw size={15} {...I} /> Change
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onCustomMusicChange?.(null);
                                                onMusicChange('beats');
                                            }}
                                            className={linkBtn}
                                        >
                                            <Trash2 size={15} {...I} /> Remove
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    disabled={uploadingMusic}
                                    onClick={() => musicInputRef.current?.click()}
                                    className="col-span-1 flex min-h-[56px] items-center gap-3 rounded-2xl border border-dashed border-velvet-ink/30 px-4 py-2.5 text-left transition-colors hover:border-velvet-ink/60 sm:col-span-2"
                                >
                                    {uploadingMusic ? <Loader2 size={18} {...I} className="animate-spin text-velvet-ink motion-reduce:animate-none" /> : <Upload size={18} {...I} className="text-velvet-ink" />}
                                    <span>
                                        <span className="block text-[15px] font-semibold text-velvet-ink">{uploadingMusic ? 'Uploading your song…' : 'Upload your own song'}</span>
                                        <span className="block text-sm text-velvet-muted">MP3, M4A, WAV, AAC or OGG, up to 8MB</span>
                                    </span>
                                </button>
                            )}
                        </div>
                        <input ref={musicInputRef} type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" className="hidden" onChange={handleAudioUpload} />
                        <ErrorRow message={musicError} onDismiss={() => setMusicError('')} />
                    </Step>

                    {showContinue ? (
                        <div className="pt-2 text-center">
                            <p className="mx-auto max-w-md text-sm leading-relaxed text-velvet-muted">
                                Your words, photos, look and music all travel inside the private link when you unlock.
                            </p>
                            <button type="button" onClick={onContinue} className={`${ghostBtn} mt-4 min-h-[56px] w-full !px-4 text-base sm:w-auto sm:!px-7`}>
                                Looking good. Continue to unlock
                                <ArrowDown size={18} {...I} />
                            </button>
                        </div>
                    ) : (
                        <div className="rounded-card border border-velvet-line bg-velvet-2/70 p-5 text-center sm:p-6">
                            <p className="text-[15px] font-semibold text-velvet-ink">Edits update your magic link. Links you already sent keep the version you sent.</p>
                            <button
                                type="button"
                                onClick={() => {
                                    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
                                    const el = document.getElementById('prm-magiclink');
                                    if (el) el.scrollIntoView({ behavior, block: 'start' });
                                    else window.scrollTo({ top: 0, behavior });
                                }}
                                className={`${ghostBtn} mt-4`}
                            >
                                <Link2 size={18} {...I} /> See your magic link
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
