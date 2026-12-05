'use client';

import { useEffect, useId, useState } from 'react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import Button from '@/components/ui/Button';
import { Switch } from '@/components/upsell/ReminderToggle';
import { toast } from '@/components/ui/toast';
import { track } from '@/lib/track';
import { cn } from '@/lib/utils';
import { TRACK_PATH, blockedText, failureText, getSocial, patchSocial, whenLabel } from './ownerApi';

const TONES = {
    velvet: { rule: 'border-velvet-line', ink: 'text-velvet-ink', sub: 'text-velvet-muted', accent: 'accent-gold-400 [color-scheme:dark]', ring: 'focus-visible:outline-gold-300', button: 'velvet' },
    paper: { rule: 'border-line', ink: 'text-ink', sub: 'text-muted', accent: 'accent-brand-600', ring: 'focus-visible:outline-brand-600', button: 'secondary' },
};

/**
 * SocialSettings({ page, onSaved, tone = 'velvet'|'paper', className })
 *
 * The creator's switches for "Their reaction" and the live party, for the
 * card's Premiere settings sheet (below PremiereSetup). Self-contained: it
 * reads GET /api/birthday/{id}/social and writes each change at once with
 * PATCH (edit token from this phone's localStorage), so it needs only the card.
 *
 *   Ask {name} to record a reaction for you   switch (Premiere and up; needs the tick)
 *   {name} is 18 or older                      required tick; once saved it stays on
 *   More than one person might open it        up to 3 people can send one
 *   Live party room                            switch (Group; on by default)
 *
 * It says why the reaction switch is unavailable (kids' looks, under 18) and
 * renders nothing at all when neither feature is live or on this plan.
 * `page` needs { id, recipientName, ent? }. `onSaved({ field: 'social', value })`
 * gets the route's `social` after each save: value.reactionActive is the card's
 * `reactionAsk`, value.party its `party` window, value.reactionAsk the saved switch.
 * Tracks reaction_setting_on / reaction_setting_off.
 */
export default function SocialSettings({ page, onSaved, tone = 'velvet', className }) {
    const t = TONES[tone] || TONES.velvet;
    const headingId = useId();
    const adultId = useId();
    const cardId = page?.id;
    const name = (page?.recipientName || '').trim() || 'them';

    const [social, setSocial] = useState(null);
    const [state, setState] = useState('loading'); // loading | ready | error
    const [loadProblem, setLoadProblem] = useState('');
    const [reloads, setReloads] = useState(0);
    const [busy, setBusy] = useState('');
    const [problem, setProblem] = useState('');
    const [adultTick, setAdultTick] = useState(false);

    useEffect(() => {
        if (!cardId) return undefined;
        let alive = true;
        (async () => {
            const result = await getSocial(cardId);
            if (!alive) return;
            if (result.ok) {
                setSocial(result.social);
                setState('ready');
            } else {
                setLoadProblem(failureText(result, 'We could not load these settings.'));
                setState('error');
            }
        })();
        return () => {
            alive = false;
        };
    }, [cardId, reloads]);

    const retry = () => {
        setState('loading');
        setReloads((n) => n + 1);
    };

    const save = async (key, patch, { event, said }) => {
        setBusy(key);
        setProblem('');
        const result = await patchSocial(cardId, patch);
        setBusy('');
        if (!result.ok) {
            setProblem(result.code === 'reaction_not_allowed' && blockedText(result.reason)
                ? blockedText(result.reason)
                : failureText(result, 'That did not save. Try again in a moment.'));
            return;
        }
        setSocial(result.social);
        if (event) track(event, { path: TRACK_PATH, cardId });
        toast({ title: said, tone: 'success' });
        onSaved?.({ field: 'social', value: result.social });
    };

    if (!cardId) return null;
    if (state === 'loading') {
        return (
            <p role="status" className={cn('m-0 flex items-center gap-2 py-4 text-sm', t.sub, className)}>
                <FlameSpinner size={16} tone={tone === 'velvet' ? 'gold' : 'brand'} /> Loading reaction and party settings…
            </p>
        );
    }
    if (state === 'error') {
        return (
            <div className={cn('py-4', className)}>
                <p role="alert" className={cn('m-0 text-sm', t.ink)}>{loadProblem}</p>
                {loadProblem.startsWith('Open this card') ? null : <Button variant={t.button} className="mt-2" onClick={retry}>Try again</Button>}
            </div>
        );
    }

    const showReaction = social.reactionsLive;
    const showParty = social.partyLive && !!page?.ent?.party;
    if (!showReaction && !showParty) return null;

    const blocked = social.reactionBlocked;
    const adultOn = social.reactionAdult || adultTick;
    const hintId = `${adultId}-hint`;
    // Why the switch cannot be turned on yet: shown beside it at full contrast (a disabled switch is dimmed).
    const gate = blocked ? blockedText(blocked) : !adultOn ? `Tick “${name} is 18 or older” below first.` : '';
    const gated = !social.reactionAsk && !!gate;
    const title = showReaction && showParty ? 'Reaction and live party' : showReaction ? 'Their reaction' : 'Live party';

    return (
        <section aria-labelledby={headingId} className={cn('border-t pt-4', t.rule, className)}>
            <h3 id={headingId} className={cn('m-0 text-[17px] font-semibold', t.ink)}>{title}</h3>

            {showReaction ? (
                <div className="mt-2">
                    <Switch
                        tone={tone}
                        checked={social.reactionAsk}
                        // Turning it off is always allowed, even when the look or age now blocks it.
                        disabled={busy === 'ask' || gated}
                        onChange={(next) => save('ask', next ? { reactionAsk: true, reactionAdult: true } : { reactionAsk: false }, {
                            event: next ? 'reaction_setting_on' : 'reaction_setting_off',
                            said: next ? `${name} will be asked for a reaction` : 'Reaction request is off',
                        })}
                        label={`Ask ${name} to record a reaction for you`}
                        description={`A short video of ${name}’s reaction when they open it. They can say no, and you get an email if they send one.`}
                    />
                    {gate ? <p className={cn('m-0 pb-1 text-sm', t.sub)}>{gate}</p> : null}
                    {!blocked ? (
                        <label htmlFor={adultId} className="flex min-h-[48px] cursor-pointer items-center gap-3 py-1">
                            <input
                                id={adultId}
                                type="checkbox"
                                checked={adultOn}
                                disabled={social.reactionAdult || busy === 'ask'}
                                onChange={(event) => setAdultTick(event.target.checked)}
                                aria-describedby={hintId}
                                className={cn('h-[22px] w-[22px] shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2', t.accent, t.ring)}
                            />
                            <span className={cn('text-[15px] font-medium', t.ink)}>
                                {name} is 18 or older
                                <span id={hintId} className={cn('block text-sm font-normal', t.sub)}>
                                    {social.reactionAdult ? 'Confirmed.' : 'Required: only adults are asked to record themselves.'}
                                </span>
                            </span>
                        </label>
                    ) : null}
                    {!blocked && social.reactionAsk ? (
                        <Switch
                            tone={tone}
                            checked={social.reactionMax > 1}
                            disabled={busy === 'max'}
                            onChange={(next) => save('max', { reactionMax: next ? 3 : 1 }, { said: next ? 'Up to 3 people can send a reaction' : 'One reaction can be sent' })}
                            label="More than one person might open it"
                            description="A shared phone or chat: up to 3 people can each send a reaction."
                        />
                    ) : null}
                </div>
            ) : null}

            {showParty ? (
                <div className={cn(showReaction && 'mt-1')}>
                    <Switch
                        tone={tone}
                        checked={!social.partyOff}
                        disabled={busy === 'party'}
                        onChange={(next) => save('party', { partyOff: !next }, { said: next ? 'Live party room is on' : 'Live party room is off' })}
                        label="Live party room"
                        description={
                            !social.partyOff && social.party?.opensAt
                                ? `Friends open the card together, live. The room opens ${whenLabel(social.party.opensAt)}. Nothing is recorded.`
                                : 'Friends open the card together, live, with a link only you share. Nothing is recorded.'
                        }
                    />
                </div>
            ) : null}

            {problem ? <p role="alert" className={cn('m-0 mt-2 text-sm', t.ink)}>{problem}</p> : null}
        </section>
    );
}
