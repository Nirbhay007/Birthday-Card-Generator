'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Pause, PenLine, Play } from 'lucide-react';
import ChoiceGroup from './Choice';
import { fmt } from '@/lib/songs/copy';
import { sampleFor } from '@/lib/songs/samples';
import {
    GENRES,
    LIMITS,
    MINOR_AGE,
    MINOR_BLOCKED_GENRES,
    MINOR_BLOCKED_RELATIONSHIPS,
    RELATIONSHIPS,
    TONES,
    VOICES,
} from '@/lib/songs/validate';
import './song.css';

const TOTAL = 5;
const STEP_OF_FIELD = { name: 0, sayAs: 0, relationship: 1, age: 1, facts: 2, genre: 3, tone: 3, language: 4, voice: 4 };
const SAY_AS_RE = /^[\p{L}\p{M}\s'’.-]+$/u;
const HAS_LETTER_RE = /\p{L}/u;

function initialValues(initial, card) {
    const b = initial || {};
    const facts = Array.isArray(b.facts) ? b.facts : [];
    const age = b.age ?? card?.age;
    return {
        name: String(b.name ?? card?.recipientName ?? '').slice(0, LIMITS.nameMax),
        sayAs: b.sayAs ?? '',
        relationship: b.relationship ?? card?.suggestedRelationship ?? '',
        age: age === null || age === undefined ? '' : String(age),
        facts: [facts[0] || '', facts[1] || '', facts[2] || ''],
        genre: b.genre ?? 'pop',
        tone: b.tone ?? 'sweet',
        language: b.language ?? 'en',
        voice: b.voice ?? 'female',
    };
}

const ageOf = (raw) => {
    const text = String(raw ?? '').trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isInteger(n) ? n : NaN;
};

/** Per-field checks for one step: the same rules as the server (validate.js), so a mistake never costs a round trip. */
function checkStep(step, v) {
    const errors = {};
    if (step === 0) {
        const name = v.name.trim();
        if (!name || !HAS_LETTER_RE.test(name)) errors.name = 'required';
        const sayAs = v.sayAs.trim();
        if (sayAs && !SAY_AS_RE.test(sayAs)) errors.sayAs = 'invalid';
    } else if (step === 1) {
        if (!v.relationship) errors.relationship = 'required';
        const age = ageOf(v.age);
        if (Number.isNaN(age) || (age !== null && (age < LIMITS.ageMin || age > LIMITS.ageMax))) errors.age = 'invalid';
        else if (age !== null && age < MINOR_AGE && MINOR_BLOCKED_RELATIONSHIPS.includes(v.relationship)) errors.relationship = 'minor_romantic';
    } else if (step === 3) {
        const age = ageOf(v.age);
        if (age !== null && !Number.isNaN(age) && age < MINOR_AGE && MINOR_BLOCKED_GENRES.includes(v.genre)) errors.genre = 'minor_genre';
    }
    return errors;
}

function toBrief(v) {
    const age = ageOf(v.age);
    return {
        name: v.name.trim(),
        sayAs: v.sayAs.trim(),
        relationship: v.relationship,
        age: age === null || Number.isNaN(age) ? null : age,
        facts: v.facts.map((f) => f.trim()).filter(Boolean),
        genre: v.genre,
        tone: v.tone,
        voice: v.voice,
        language: v.language,
    };
}

/**
 * BriefForm({ copy, card, initial, languages, editing, draftsLeft, onSubmit, onCancel })
 *
 * The five-question brief, one question per screen, prefilled from the card.
 *   copy       getCopy(lang)
 *   card       GET /api/songs → card { recipientName, suggestedRelationship, age }
 *   initial    an earlier brief (editing the details of a draft), or null
 *   languages  the sung languages the server offers (['en','hinglish'] in
 *              production until Hindi is switched on)
 *   editing    true when the brief belongs to a draft that already has lyrics:
 *              the last button says "Rewrite" and names the draft it uses
 *   onSubmit   (brief) → Promise<{ ok, errors? }>; errors is the API's field → code map,
 *              shown under the field, and the form jumps to the earliest one
 *   onCancel   shown only when editing: keep the current lyrics
 * A Sample button shows beside a style only when lib/songs/samples.js has a
 * clip for it. Enter moves to the next question; focus goes to each new heading.
 */
export default function BriefForm({ copy, card, initial = null, languages = ['en', 'hinglish'], editing = false, draftsLeft = 0, onSubmit, onCancel }) {
    const c = copy.brief;
    const headingRef = useRef(null);
    const audioRef = useRef(null);
    const baseId = useId();
    const [step, setStep] = useState(0);
    const [values, setValues] = useState(() => initialValues(initial, card));
    const [errors, setErrors] = useState({});
    const [sending, setSending] = useState(false);
    const [sampleGenre, setSampleGenre] = useState(null);

    const age = ageOf(values.age);
    const minor = age !== null && !Number.isNaN(age) && age < MINOR_AGE;
    const name = values.name.trim() || card?.recipientName || '';

    useEffect(() => {
        headingRef.current?.focus({ preventScroll: true });
    }, [step]);

    useEffect(() => {
        const holder = audioRef;
        return () => holder.current?.pause();
    }, []);

    const set = (patch) => {
        setValues((prev) => ({ ...prev, ...patch }));
        setErrors((prev) => {
            const next = { ...prev };
            for (const key of Object.keys(patch)) delete next[key];
            return next;
        });
    };

    const stopSample = () => {
        audioRef.current?.pause();
        setSampleGenre(null);
    };

    const toggleSample = (genre) => {
        if (sampleGenre === genre) {
            stopSample();
            return;
        }
        const clip = sampleFor(genre);
        if (!clip) return;
        if (!audioRef.current) {
            const audio = new Audio();
            audio.addEventListener('ended', () => setSampleGenre(null));
            audioRef.current = audio;
        }
        const audio = audioRef.current;
        audio.src = clip.src;
        audio.currentTime = 0;
        audio.play().then(() => setSampleGenre(genre), () => setSampleGenre(null));
    };

    const go = (next) => {
        stopSample();
        setStep(next);
    };

    const changeAge = (raw) => {
        const next = ageOf(raw);
        const nowMinor = next !== null && !Number.isNaN(next) && next < MINOR_AGE;
        const patch = { age: raw.replace(/[^\d]/g, '').slice(0, 3) };
        if (nowMinor && MINOR_BLOCKED_RELATIONSHIPS.includes(values.relationship)) patch.relationship = '';
        if (nowMinor && MINOR_BLOCKED_GENRES.includes(values.genre)) patch.genre = 'pop';
        set(patch);
    };

    const advance = async (event) => {
        event?.preventDefault();
        if (sending) return;
        const found = checkStep(step, values);
        if (Object.keys(found).length) {
            setErrors(found);
            return;
        }
        if (step < TOTAL - 1) {
            go(step + 1);
            return;
        }
        for (let s = 0; s < TOTAL; s += 1) {
            const bad = checkStep(s, values);
            if (Object.keys(bad).length) {
                setErrors(bad);
                go(s);
                return;
            }
        }
        setSending(true);
        const result = await onSubmit(toBrief(values));
        setSending(false);
        if (result && !result.ok && result.errors && typeof result.errors === 'object') {
            setErrors(result.errors);
            const first = Math.min(...Object.keys(result.errors).map((k) => STEP_OF_FIELD[k] ?? TOTAL - 1));
            go(first);
        }
    };

    const fieldError = (key) => (errors[key] ? c.errors[errors[key]] || c.errors.invalid : '');
    const errId = (key) => `${baseId}-${key}-err`;
    const last = step === TOTAL - 1;

    const relationshipOptions = RELATIONSHIPS.map((id) => ({
        id,
        label: copy.relationships[id],
        disabled: minor && MINOR_BLOCKED_RELATIONSHIPS.includes(id),
    }));
    const genreOptions = GENRES.map((id) => {
        const clip = sampleFor(id);
        const label = copy.genres[id].name;
        return {
            id,
            label,
            desc: copy.genres[id].desc,
            disabled: minor && MINOR_BLOCKED_GENRES.includes(id),
            extra: clip ? (
                <button
                    type="button"
                    className="sg-sample"
                    onClick={() => toggleSample(id)}
                    aria-pressed={sampleGenre === id}
                    aria-label={fmt(c.sampleAria, { genre: label })}
                >
                    {sampleGenre === id ? <Pause size={14} strokeWidth={2} aria-hidden="true" /> : <Play size={14} strokeWidth={2} aria-hidden="true" />}
                    {sampleGenre === id ? c.samplePlaying : c.sample}
                </button>
            ) : null,
        };
    });
    const hasSample = genreOptions.some((o) => o.extra);
    const languageOptions = ['en', 'hinglish', 'hi']
        .filter((id) => languages.includes(id))
        .map((id) => ({ id, label: copy.languages[id].name, desc: copy.languages[id].desc }));

    const titles = [
        c.q1Title,
        fmt(c.q2Title, { name: name || '…' }),
        fmt(c.q3Title, { name: name || '…' }),
        c.q4Title,
        c.q5Title,
    ];
    const hints = [c.q1Hint, c.q2Hint, c.q3Hint, c.q4Hint, c.q5Hint];

    return (
        <form className="sg-brief" onSubmit={advance} noValidate data-song-brief="" data-step={step + 1}>
            <div className="sg-brief-top">
                {step > 0 ? (
                    <button type="button" className="sg-iconbtn" onClick={() => go(step - 1)} aria-label={copy.back}>
                        <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                ) : (
                    <span className="sg-iconbtn-spacer" aria-hidden="true" />
                )}
                <p className="sg-brief-count">{fmt(c.progress, { n: step + 1, total: TOTAL })}</p>
            </div>
            <div className="sg-prog" aria-hidden="true">
                {Array.from({ length: TOTAL }, (_, i) => <span key={i} data-on={i <= step ? 'true' : 'false'} />)}
            </div>

            <h2 ref={headingRef} tabIndex={-1} className="sg-q-title">{titles[step]}</h2>
            <p className="sg-q-hint">{hints[step]}</p>

            {step === 0 ? (
                <div className="sg-fields">
                    <div className="sg-field">
                        <label htmlFor={`${baseId}-name`} className="sg-label">{c.nameLabel}</label>
                        <input
                            id={`${baseId}-name`}
                            className="sg-input"
                            value={values.name}
                            onChange={(e) => set({ name: e.target.value })}
                            maxLength={LIMITS.nameMax}
                            placeholder={c.namePlaceholder}
                            autoComplete="off"
                            autoCapitalize="words"
                            enterKeyHint="next"
                            aria-invalid={errors.name ? 'true' : undefined}
                            aria-describedby={errors.name ? errId('name') : undefined}
                            data-song-name=""
                        />
                        {errors.name ? <p id={errId('name')} className="sg-error" role="alert">{fieldError('name')}</p> : null}
                    </div>
                    <div className="sg-field">
                        <label htmlFor={`${baseId}-sayas`} className="sg-label">{c.sayAsLabel}</label>
                        <input
                            id={`${baseId}-sayas`}
                            className="sg-input"
                            value={values.sayAs}
                            onChange={(e) => set({ sayAs: e.target.value })}
                            maxLength={LIMITS.sayAsMax}
                            placeholder={c.sayAsPlaceholder}
                            autoComplete="off"
                            enterKeyHint="next"
                            aria-invalid={errors.sayAs ? 'true' : undefined}
                            aria-describedby={`${baseId}-sayas-hint${errors.sayAs ? ` ${errId('sayAs')}` : ''}`}
                        />
                        <p id={`${baseId}-sayas-hint`} className="sg-hint">{c.sayAsHint}</p>
                        {errors.sayAs ? <p id={errId('sayAs')} className="sg-error" role="alert">{fieldError('sayAs')}</p> : null}
                    </div>
                </div>
            ) : null}

            {step === 1 ? (
                <div className="sg-fields">
                    <div className="sg-field">
                        <span id={`${baseId}-rel`} className="sg-label">{c.relationshipLabel}</span>
                        <ChoiceGroup labelledBy={`${baseId}-rel`} options={relationshipOptions} value={values.relationship} onChange={(id) => set({ relationship: id })} />
                        {errors.relationship ? <p className="sg-error" role="alert">{fieldError('relationship')}</p> : null}
                    </div>
                    <div className="sg-field">
                        <label htmlFor={`${baseId}-age`} className="sg-label">{c.ageLabel}</label>
                        <input
                            id={`${baseId}-age`}
                            className="sg-input sg-input-short"
                            value={values.age}
                            onChange={(e) => changeAge(e.target.value)}
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder={c.agePlaceholder}
                            autoComplete="off"
                            enterKeyHint="next"
                            aria-invalid={errors.age ? 'true' : undefined}
                            aria-describedby={`${baseId}-age-hint${errors.age ? ` ${errId('age')}` : ''}`}
                        />
                        <p id={`${baseId}-age-hint`} className="sg-hint">{c.ageHint}</p>
                        {errors.age ? <p id={errId('age')} className="sg-error" role="alert">{fieldError('age')}</p> : null}
                    </div>
                </div>
            ) : null}

            {step === 2 ? (
                <div className="sg-fields">
                    {values.facts.map((fact, i) => (
                        <div className="sg-field" key={i}>
                            <label htmlFor={`${baseId}-fact${i}`} className="sg-label">{fmt(c.factLabel, { n: i + 1 })}</label>
                            <input
                                id={`${baseId}-fact${i}`}
                                className="sg-input"
                                value={fact}
                                onChange={(e) => set({ facts: values.facts.map((f, j) => (j === i ? e.target.value : f)) })}
                                maxLength={LIMITS.factMax}
                                placeholder={c.factPlaceholders[i]}
                                autoComplete="off"
                                enterKeyHint={i === 2 ? 'next' : 'done'}
                            />
                        </div>
                    ))}
                    <p className="sg-hint">{c.factsNote}</p>
                    {errors.facts ? <p className="sg-error" role="alert">{fieldError('facts')}</p> : null}
                </div>
            ) : null}

            {step === 3 ? (
                <div className="sg-fields">
                    <div className="sg-field">
                        <span id={`${baseId}-genre`} className="sg-label">{c.genreLabel}</span>
                        <ChoiceGroup labelledBy={`${baseId}-genre`} variant="card" columns={2} options={genreOptions} value={values.genre} onChange={(id) => set({ genre: id })} />
                        {hasSample ? <p className="sg-hint">{c.sampleNote}</p> : null}
                        {errors.genre ? <p className="sg-error" role="alert">{fieldError('genre')}</p> : null}
                    </div>
                    <div className="sg-field">
                        <span id={`${baseId}-tone`} className="sg-label">{c.toneLabel}</span>
                        <ChoiceGroup labelledBy={`${baseId}-tone`} options={TONES.map((id) => ({ id, label: copy.tones[id] }))} value={values.tone} onChange={(id) => set({ tone: id })} />
                        {errors.tone ? <p className="sg-error" role="alert">{fieldError('tone')}</p> : null}
                    </div>
                </div>
            ) : null}

            {step === 4 ? (
                <div className="sg-fields">
                    <div className="sg-field">
                        <span id={`${baseId}-lang`} className="sg-label">{c.languageLabel}</span>
                        <ChoiceGroup labelledBy={`${baseId}-lang`} variant="card" options={languageOptions} value={values.language} onChange={(id) => set({ language: id })} />
                        {values.language === 'hi' ? <p className="sg-hint">{c.hiNote}</p> : null}
                        {errors.language ? <p className="sg-error" role="alert">{fieldError('language')}</p> : null}
                    </div>
                    <div className="sg-field">
                        <span id={`${baseId}-voice`} className="sg-label">{c.voiceLabel}</span>
                        <ChoiceGroup labelledBy={`${baseId}-voice`} options={VOICES.map((id) => ({ id, label: copy.voices[id] }))} value={values.voice} onChange={(id) => set({ voice: id })} />
                        {errors.voice ? <p className="sg-error" role="alert">{fieldError('voice')}</p> : null}
                    </div>
                </div>
            ) : null}

            <div className="sg-brief-actions">
                <button type="submit" className="sg-btn sg-btn-primary sg-btn-block" disabled={sending} data-song-next="">
                    {last ? (
                        <>
                            <PenLine size={18} strokeWidth={1.75} aria-hidden="true" />
                            {editing ? c.rewrite : c.write}
                        </>
                    ) : (
                        <>
                            {copy.next}
                            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                        </>
                    )}
                </button>
                {last && editing ? <p className="sg-hint sg-center">{fmt(c.rewriteCost, { n: draftsLeft })}</p> : null}
                {last && !editing ? <p className="sg-hint sg-center">{copy.lyrics.payLater}</p> : null}
                {editing && onCancel ? (
                    <button type="button" className="sg-btn sg-btn-quiet sg-btn-block" onClick={onCancel}>{c.cancelEdit}</button>
                ) : null}
            </div>
        </form>
    );
}

export { BriefForm };
