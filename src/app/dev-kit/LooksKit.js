'use client';

/**
 * Growth-round creative pack playground for /dev-kit: every look (grouped as
 * in the picker), the handwritten letter on any look, the celebration sounds
 * by look, the ambience and balloons, and the OG images of the six new looks.
 * Development only (the page notFound()s in production).
 */
import { useState } from 'react';
import Button from '@/components/ui/Button';
import CardPreview from '@/components/card-preview/CardPreview';
import HandwrittenMessage from '@/components/card/HandwrittenMessage';
import Ambience from '@/components/ambience/Ambience';
import CelebrationBackground from '@/components/CelebrationBackground';
import { CARD_LOOKS, LOOK_GROUPS, lookName } from '@/lib/cardLooks';

const SHORT = 'Happy birthday to the person who makes every ordinary day feel like a festival. Stay wild, stay kind.';
const HINDI = 'जन्मदिन मुबारक हो! आपकी हर सुबह खुशियों से भरी हो और हर शाम मुस्कान से रोशन। हमेशा ऐसे ही हँसते रहिए।';
const LONG = Array.from({ length: 18 }, (_, i) => `Line ${i + 1}: thank you for every little thing you did this year, and for the big ones too.`).join('\n');
const SAMPLES = { short: SHORT, hindi: HINDI, long: LONG, emoji: 'Happy birthday, Meera 🎂🎉 you are my favourite person in the world ✨' };
const NEW_LOOKS = ['newyear', 'christmas', 'diwali', 'dino', 'space', 'superhero'];
const SOUND_KINDS = ['open', 'candles', 'gift', 'love'];

function Field({ label, children }) {
    return (
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-[0.14em] text-subtle">
            {label}
            {children}
        </label>
    );
}

function LookSelect({ value, onChange, id }) {
    return (
        <select
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium normal-case tracking-normal text-ink"
        >
            {CARD_LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
    );
}

export default function LooksKit() {
    const [letterLook, setLetterLook] = useState('royal');
    const [sample, setSample] = useState('short');
    const [replay, setReplay] = useState(0);
    const [soundLook, setSoundLook] = useState('christmas');
    const [soundNote, setSoundNote] = useState('');
    const [ambLook, setAmbLook] = useState('');

    const playSound = async (kind) => {
        const sfx = await import('@/lib/sfx');
        sfx.unlockSfx();
        // unlockSfx() resumes asynchronously the first time; give it a beat.
        window.setTimeout(() => {
            const ok = sfx.playMoment(kind, soundLook);
            setSoundNote(ok ? `${kind} · ${lookName(soundLook)}: played` : `${kind}: skipped (gap, or a louder moment is still ringing)`);
        }, 60);
    };

    return (
        <>
            <section id="looks" aria-labelledby="looks-title" className="py-2">
                <h2 id="looks-title" className="font-display text-display-m">Looks · {CARD_LOOKS.length}</h2>
                <p className="mt-1 text-sm text-muted">Grouped as in the picker. Every tile is a live CardPreview.</p>
                <div className="mt-5 flex flex-col gap-8">
                    {LOOK_GROUPS.map((group) => (
                        <div key={group.id}>
                            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-subtle">{group.label}</p>
                            <div className="flex flex-wrap gap-4">
                                {CARD_LOOKS.filter((l) => l.group === group.id).map((l) => (
                                    <figure key={l.id} className="m-0 flex flex-col items-center gap-2">
                                        <CardPreview theme={l.id} variant="paid" size="sm" mode="full" name="Ananya" sender="Ravi" message={SHORT} />
                                        <figcaption className="text-sm font-semibold text-ink">{l.name}</figcaption>
                                    </figure>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            <section id="letter" aria-labelledby="letter-title" className="py-2">
                <h2 id="letter-title" className="font-display text-display-m">Handwritten letter</h2>
                <p className="mt-1 text-sm text-muted">Pick a look and a message. Replay restarts the write-on; the toggle under the paper swaps to plain text.</p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                    <Field label="Look"><LookSelect id="letter-look" value={letterLook} onChange={setLetterLook} /></Field>
                    <Field label="Message">
                        <select
                            value={sample}
                            onChange={(e) => setSample(e.target.value)}
                            className="h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium normal-case tracking-normal text-ink"
                        >
                            {Object.keys(SAMPLES).map((k) => <option key={k} value={k}>{k}</option>)}
                        </select>
                    </Field>
                    <Button variant="secondary" onClick={() => setReplay((n) => n + 1)}>Replay</Button>
                </div>
                <div
                    data-theme={letterLook}
                    className="mt-4 rounded-card px-4 py-10 md:px-10"
                    style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)', fontFamily: 'var(--font-body)' }}
                >
                    <HandwrittenMessage
                        key={`${letterLook}-${sample}-${replay}`}
                        text={SAMPLES[sample]}
                        recipientName="Meera"
                        senderName="Ravi"
                        theme={letterLook}
                        showSalutation
                        showSignoff
                    />
                </div>
            </section>

            <section id="sounds" aria-labelledby="sounds-title" className="py-2">
                <h2 id="sounds-title" className="font-display text-display-m">Celebration sounds</h2>
                <p className="mt-1 text-sm text-muted">Web Audio, no files. The first tap unlocks audio; each kind has its own minimum gap.</p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                    <Field label="Look"><LookSelect id="sound-look" value={soundLook} onChange={setSoundLook} /></Field>
                    {SOUND_KINDS.map((kind) => (
                        <Button key={kind} variant="secondary" onClick={() => playSound(kind)}>{kind}</Button>
                    ))}
                </div>
                <p className="mt-3 min-h-[1.5rem] text-sm text-muted" aria-live="polite">{soundNote}</p>
            </section>

            <section id="ambience" aria-labelledby="ambience-title" className="py-2">
                <h2 id="ambience-title" className="font-display text-display-m">Ambience and balloons</h2>
                <p className="mt-1 text-sm text-muted">Full-screen canvas and floating emoji for one look at a time (they sit over the page; pointer events pass through).</p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                    <Field label="Look">
                        <select
                            value={ambLook}
                            onChange={(e) => setAmbLook(e.target.value)}
                            className="h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium normal-case tracking-normal text-ink"
                        >
                            <option value="">Off</option>
                            {CARD_LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                        </select>
                    </Field>
                </div>
                {ambLook ? (
                    <div data-theme={ambLook}>
                        <Ambience key={`amb-${ambLook}`} theme={ambLook} />
                        <CelebrationBackground key={`bal-${ambLook}`} theme={ambLook} phase="open" />
                    </div>
                ) : null}
            </section>

            <section id="og" aria-labelledby="og-title" className="py-2">
                <h2 id="og-title" className="font-display text-display-m">Share images of the new looks</h2>
                <p className="mt-1 text-sm text-muted">/api/og for each growth look (rendered locally; production serves them from R2).</p>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {NEW_LOOKS.map((id) => (
                        <figure key={id} className="m-0">
                            {/* eslint-disable-next-line @next/next/no-img-element -- a dev playground, not a shipped surface */}
                            <img
                                src={`/api/og?name=Riya&theme=${id}`}
                                alt={`${lookName(id)} share image`}
                                width="1200"
                                height="630"
                                loading="lazy"
                                className="h-auto w-full rounded-xl border border-line"
                            />
                            <figcaption className="mt-1 text-sm text-muted">{lookName(id)}</figcaption>
                        </figure>
                    ))}
                </div>
            </section>
        </>
    );
}
