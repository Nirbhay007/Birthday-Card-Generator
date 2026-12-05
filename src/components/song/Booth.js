'use client';

import { useEffect, useState } from 'react';
import { Check, LoaderCircle, RotateCw } from 'lucide-react';
import Vinyl from './Vinyl';
import { fmt } from '@/lib/songs/copy';
import './song.css';

// Seconds into a take at which each stage starts. A render has no real progress
// to report, so the stages are honest pacing, never a percentage.
const STAGE_AT = [0, 15, 40, 70, 95];

function useElapsedSeconds() {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        const t0 = Date.now();
        const tick = () => setSeconds(Math.floor((Date.now() - t0) / 1000));
        const id = window.setInterval(tick, 1000);
        return () => window.clearInterval(id);
    }, []);
    return seconds;
}

/**
 * Booth({ copy, name, take, previous, emailGiven, gaveUp, starting, onCheck, onRecordAgain })
 *
 * Waiting for a take, shown after payment and for take 2: a record being cut
 * under an ON AIR lamp with two VU meters, and five stages (Warming up the band
 * → Laying the beat → Singing {name}'s name → Mixing → Pressing). No percentage
 * and no countdown. Under reduced motion the disc, meters and lamp are still.
 *   take          the take in flight, or a failed one, or null (paid, the first take is starting)
 *   previous      an earlier ready take the owner can listen to meanwhile, or null
 *   emailGiven    the owner gave an email at checkout (picks the "taking longer" wording)
 *   gaveUp        the studio stopped polling after 10 minutes: "Check again"
 *   starting      a retry is being requested
 *   onCheck       look again now
 *   onRecordAgain record this take again (a failed take is not counted)
 * "Taking a little longer" appears once the server says the render is past its
 * typical time (take.etaSec at its floor of 5).
 */
export default function Booth({ copy, name, take = null, previous = null, emailGiven = false, gaveUp = false, starting = false, onCheck, onRecordAgain }) {
    const c = copy.booth;
    const elapsed = useElapsedSeconds();
    const failed = take?.status === 'failed';
    const stage = STAGE_AT.reduce((at, from, i) => (elapsed >= from ? i : at), 0);
    const slow = !failed && take?.etaSec !== null && take?.etaSec !== undefined && take.etaSec <= 5;
    const stageText = fmt(c.stages[stage], { name });

    return (
        <section className="sg-booth" data-song-booth="" data-state={failed ? 'failed' : 'recording'}>
            <h2 className="sg-q-title sg-center" tabIndex={-1}>{failed ? c.failedTitle : fmt(c.title, { name })}</h2>

            <div className="sg-booth-stage" aria-hidden="true">
                <div className="sg-onair" data-on={failed ? 'false' : 'true'}>
                    <span className="sg-onair-lamp" />
                    {c.onAir}
                </div>
                <div className="sg-booth-deck">
                    <div className="sg-vu" data-side="left"><span /></div>
                    <Vinyl initial={name} playing={!failed} size={196} arm="down" className="sg-booth-vinyl" />
                    <div className="sg-vu" data-side="right"><span /></div>
                </div>
            </div>

            {failed ? (
                <div className="sg-booth-failed">
                    <p>{c.failedBody}</p>
                    <button type="button" className="sg-btn sg-btn-primary" onClick={onRecordAgain} disabled={starting} data-song-again="">
                        {starting ? <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="sg-spin" /> : <RotateCw size={18} strokeWidth={1.75} aria-hidden="true" />}
                        {c.failedAgain}
                    </button>
                </div>
            ) : (
                <>
                    {take && take.n > 1 ? <p className="sg-booth-take">{fmt(c.waitingTake, { n: take.n })}</p> : null}
                    <p className="sg-stage-now" role="status" aria-live="polite" data-song-stage={stage}>{stageText}</p>
                    <ol className="sg-stages" aria-hidden="true">
                        {c.stages.map((text, i) => (
                            <li key={i} data-state={i < stage ? 'done' : i === stage ? 'now' : 'next'}>
                                <span className="sg-stage-mark">{i < stage ? <Check size={12} strokeWidth={3} /> : null}</span>
                                {fmt(text, { name })}
                            </li>
                        ))}
                    </ol>
                    <p className="sg-booth-hint">{slow ? (emailGiven ? c.slowEmail : c.slowNoEmail) : c.hint}</p>
                    {gaveUp ? (
                        <div className="sg-booth-failed">
                            <p>{c.gaveUp}</p>
                            <button type="button" className="sg-btn sg-btn-quiet" onClick={onCheck}>{c.checkAgain}</button>
                        </div>
                    ) : null}
                </>
            )}

            {previous?.audioUrl ? (
                <div className="sg-listen">
                    <p className="sg-label" id="sg-listen-prev">{fmt(c.listenPrev, { n: previous.n })}</p>
                    <audio controls preload="none" src={previous.audioUrl} aria-labelledby="sg-listen-prev" className="sg-audio" />
                </div>
            ) : null}
        </section>
    );
}

export { Booth };
