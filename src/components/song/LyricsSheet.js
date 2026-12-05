'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Check, Disc3, Pencil, RefreshCw, TriangleAlert } from 'lucide-react';
import ChoiceGroup from './Choice';
import { fmt } from '@/lib/songs/copy';
import { GENRES, LIMITS, MINOR_AGE, MINOR_BLOCKED_GENRES, TONES, VOICES } from '@/lib/songs/validate';
import './song.css';

const NUDGES = {
    en: ['funnier', 'emotional', 'simpler'],
    hi: ['funnier', 'emotional', 'simpler'],
    hinglish: ['funnier', 'emotional', 'simpler', 'more_hindi', 'more_english'],
};

/** A sheet of paper being written on, shown while the lyric writer works (a few seconds). */
export function Writing({ copy, name }) {
    return (
        <div className="sg-writing" role="status" aria-live="polite" aria-label={copy.writing.aria} data-song-writing="">
            <div className="sg-wr-paper" aria-hidden="true">
                {[78, 92, 64, 86, 70, 54].map((w, i) => (
                    <span key={i} className="sg-wr-line" style={{ '--w': `${w}%`, '--i': i }} />
                ))}
            </div>
            <h2 className="sg-wr-title">{fmt(copy.writing.title, { name })}</h2>
            <p className="sg-wr-hint">{copy.writing.hint}</p>
        </div>
    );
}

/** One piece of text that turns into an input when tapped: a lyric line or the title. */
function EditableText({ value, label, maxLength, invalid, describedBy, onCommit, className = '' }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value);
    const buttonRef = useRef(null);
    const closedRef = useRef(true);
    const refocus = useRef(false);

    useEffect(() => {
        if (!editing && refocus.current) {
            refocus.current = false;
            buttonRef.current?.focus();
        }
    });

    const open = () => {
        closedRef.current = false;
        setDraft(value);
        setEditing(true);
    };
    const close = (save) => {
        if (closedRef.current) return;
        closedRef.current = true;
        refocus.current = true;
        setEditing(false);
        const text = draft.replace(/\s+/g, ' ').trim();
        if (save && text && text !== value) onCommit(text);
    };

    if (editing) {
        return (
            <input
                className={`sg-edit-input ${className}`.trim()}
                value={draft}
                maxLength={maxLength}
                aria-label={label}
                autoFocus
                enterKeyHint="done"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => close(true)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        close(true);
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        close(false);
                    }
                }}
            />
        );
    }
    return (
        <button
            ref={buttonRef}
            type="button"
            className={`sg-edit-btn ${className}`.trim()}
            onClick={open}
            aria-label={label}
            aria-describedby={describedBy || undefined}
            data-problem={invalid ? 'true' : undefined}
        >
            <span>{value}</span>
            <Pencil size={14} strokeWidth={1.75} aria-hidden="true" className="sg-edit-pencil" />
        </button>
    );
}

function replaceLine(doc, si, li, text) {
    return {
        ...doc,
        sections: doc.sections.map((s, i) => (i !== si ? s : { ...s, lines: s.lines.map((l, j) => (j === li ? { ...l, text } : l)) })),
    };
}

/**
 * LyricsSheet({ copy, song, doc, retake, takeNumber, unavailable, saveState, problems,
 *               busy, handEdited, recordLabel, onChangeDoc, onChangeStyle, onRetrySave,
 *               onRewrite, onEditDetails, onRecord, onBack })
 *
 * The first draft on a cream lyric sheet: tap a line to change it, change the
 * sound, ask for a rewrite in one direction, then record.
 *   song        the SongView (brief, draftsLeft, takesLeft)
 *   doc         the lyrics being shown (the owner's pending edits are applied; Studio autosaves them)
 *   retake      true after the first take: the button records the next take and costs nothing more
 *   takeNumber  the take a retake will be (2)
 *   unavailable the reason songs cannot be recorded right now ('' when they can); drafts stay free
 *   saveState   'idle' | 'saving' | 'saved' | 'error' (could not reach the server: Retry) | 'invalid'
 *               (the server refused the words: see `problems`). Recording waits for both.
 *   problems    { lines: Set('<section>:<line>'), codes: string[], whole: string } from the last refused save
 *   busy        a rewrite is running: every control is off
 *   handEdited  the owner changed words themselves since the last draft (a rewrite would replace them)
 *   recordLabel the text of the pay button (price included), or the retake label
 * Controlled: edits go out through onChangeDoc / onChangeStyle and come back as `doc` / `song`.
 */
export default function LyricsSheet({
    copy,
    song,
    doc,
    retake = false,
    takeNumber = 2,
    unavailable = '',
    saveState = 'idle',
    problems = { lines: new Set(), codes: [], whole: '' },
    busy = false,
    handEdited = false,
    recordLabel,
    onChangeDoc,
    onChangeStyle,
    onRetrySave,
    onRewrite,
    onEditDetails,
    onRecord,
    onBack,
}) {
    const c = copy.lyrics;
    const baseId = useId();
    const [pending, setPending] = useState(null);
    const brief = song.brief || {};
    const minor = Number.isInteger(brief.age) && brief.age < MINOR_AGE;
    const nudges = NUDGES[brief.language] || NUDGES.en;
    const left = song.draftsLeft;
    const blocked = busy || saveState === 'saving';

    const askRewrite = (nudge) => {
        if (handEdited) {
            setPending(nudge);
            return;
        }
        onRewrite(nudge);
    };

    const messages = [
        ...problems.codes.map((code) => ({ key: code, text: c.problems[code] || copy.errors.invalid_lyrics })),
        ...(problems.whole ? [{ key: 'whole', text: problems.whole }] : []),
    ];

    return (
        <div className="sg-lyrics" data-song-lyrics="" inert={busy ? true : undefined}>
            {retake ? (
                <div className="sg-lyrics-head">
                    <button type="button" className="sg-linkbtn" onClick={onBack}>
                        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
                        {c.retakeBack}
                    </button>
                    <h2 className="sg-q-title" tabIndex={-1}>{fmt(c.retakeTitle, { n: takeNumber })}</h2>
                    <p className="sg-q-hint">{fmt(c.retakeHint, { n: takeNumber })}</p>
                </div>
            ) : (
                <div className="sg-lyrics-head">
                    <h2 className="sg-q-title" tabIndex={-1}>{c.title}</h2>
                    <p className="sg-q-hint">{c.hint}</p>
                </div>
            )}

            {unavailable ? <p className="sg-banner" role="status">{unavailable}</p> : null}

            <article className="sg-paper" aria-label={doc.title}>
                <EditableText
                    className="sg-paper-title"
                    value={doc.title}
                    label={`${c.songTitleLabel}: ${doc.title}`}
                    maxLength={LIMITS.titleMax}
                    onCommit={(text) => onChangeDoc({ ...doc, title: text })}
                />
                {doc.sections.map((section, si) => (
                    <section key={si} className="sg-paper-section" data-kind={section.kind}>
                        <p className="sg-paper-kind">{c.kinds[section.kind] || section.kind}</p>
                        {section.lines.map((line, li) => {
                            const bad = problems.lines.has(`${si}:${li}`);
                            return (
                                <EditableText
                                    key={li}
                                    className="sg-paper-line"
                                    value={line.text}
                                    label={fmt(c.editLine, { text: line.text })}
                                    maxLength={LIMITS.lineMax}
                                    invalid={bad}
                                    describedBy={bad ? `${baseId}-problems` : undefined}
                                    onCommit={(text) => onChangeDoc(replaceLine(doc, si, li, text))}
                                />
                            );
                        })}
                    </section>
                ))}
            </article>

            <div id={`${baseId}-problems`} aria-live="polite">
                {messages.length ? (
                    <div className="sg-banner sg-banner-warn" role="alert">
                        <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
                        <ul>
                            {messages.map((m) => <li key={m.key}>{m.text}</li>)}
                        </ul>
                    </div>
                ) : null}
            </div>

            <p className="sg-savestate" aria-live="polite">
                {saveState === 'saving' ? copy.saving : null}
                {saveState === 'saved' ? (
                    <>
                        <Check size={14} strokeWidth={2} aria-hidden="true" />
                        {c.lineSaved}
                    </>
                ) : null}
                {saveState === 'error' ? (
                    <button type="button" className="sg-linkbtn sg-linkbtn-warn" onClick={onRetrySave}>{c.saveFailed}</button>
                ) : null}
            </p>

            <section className="sg-panel" aria-labelledby={`${baseId}-rw`}>
                <div className="sg-panel-head">
                    <h3 id={`${baseId}-rw`} className="sg-panel-title">{c.rewriteTitle}</h3>
                    <p className="sg-panel-note" data-song-drafts={left}>
                        {left === 0 ? c.draftsNone : left === 1 ? c.draftsLeftOne : fmt(c.draftsLeft, { n: left })}
                    </p>
                </div>
                <div className="sg-chips">
                    {nudges.map((nudge) => (
                        <button
                            key={nudge}
                            type="button"
                            className="sg-chip"
                            disabled={left === 0 || blocked}
                            onClick={() => askRewrite(nudge)}
                            data-song-nudge={nudge}
                        >
                            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
                            {c.nudges[nudge]}
                        </button>
                    ))}
                </div>
                {pending ? (
                    <div className="sg-confirm" role="group" aria-label={c.rewriteReplaces}>
                        <p>{c.rewriteReplaces}</p>
                        <div className="sg-confirm-actions">
                            <button type="button" className="sg-btn sg-btn-primary" onClick={() => { const nudge = pending; setPending(null); onRewrite(nudge); }}>{c.rewriteAnyway}</button>
                            <button type="button" className="sg-btn sg-btn-quiet" onClick={() => setPending(null)}>{copy.cancel}</button>
                        </div>
                    </div>
                ) : null}
            </section>

            <section className="sg-panel" aria-labelledby={`${baseId}-snd`}>
                <div className="sg-panel-head">
                    <h3 id={`${baseId}-snd`} className="sg-panel-title">{c.soundTitle}</h3>
                    <p className="sg-panel-note">{c.soundHint}</p>
                </div>
                <div className="sg-field">
                    <span id={`${baseId}-g`} className="sg-label">{copy.brief.genreLabel}</span>
                    <ChoiceGroup
                        labelledBy={`${baseId}-g`}
                        options={GENRES.map((id) => ({ id, label: copy.genres[id].name, disabled: minor && MINOR_BLOCKED_GENRES.includes(id) }))}
                        value={brief.genre}
                        onChange={(id) => onChangeStyle({ genre: id })}
                    />
                </div>
                <div className="sg-field">
                    <span id={`${baseId}-t`} className="sg-label">{copy.brief.toneLabel}</span>
                    <ChoiceGroup labelledBy={`${baseId}-t`} options={TONES.map((id) => ({ id, label: copy.tones[id] }))} value={brief.tone} onChange={(id) => onChangeStyle({ tone: id })} />
                </div>
                <div className="sg-field">
                    <span id={`${baseId}-v`} className="sg-label">{copy.brief.voiceLabel}</span>
                    <ChoiceGroup labelledBy={`${baseId}-v`} options={VOICES.map((id) => ({ id, label: copy.voices[id] }))} value={brief.voice} onChange={(id) => onChangeStyle({ voice: id })} />
                </div>
            </section>

            {!retake ? (
                <button type="button" className="sg-linkbtn sg-details" onClick={onEditDetails}>{c.editDetails}</button>
            ) : null}

            <p className="sg-fine">{c.ai}</p>

            <div className="sg-dock">
                <button
                    type="button"
                    className={`sg-btn sg-btn-block ${retake ? 'sg-btn-primary' : 'sg-btn-pay'}`}
                    disabled={blocked || saveState === 'error' || saveState === 'invalid' || !!unavailable}
                    onClick={onRecord}
                    data-song-record=""
                >
                    <Disc3 size={18} strokeWidth={1.75} aria-hidden="true" />
                    {recordLabel}
                </button>
                {!retake ? <p className="sg-dock-note">{c.payLater}</p> : null}
            </div>
        </div>
    );
}

export { LyricsSheet };
