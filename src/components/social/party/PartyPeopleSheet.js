'use client';

import { useId, useState } from 'react';
import { Crown, LogOut, Mic, MicOff, Music2, PartyPopper, UserMinus } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import Switch from '../Switch';
import { partyColor } from './partyUtils';

function Row({ person, meId, host, confirming, onAskRemove, onMute, onRemove, onCancel }) {
    const you = person.p === meId;
    const tags = [
        person.r === 'h' ? 'Host' : null,
        person.s ? 'Guest of honour' : null,
        person.sim ? 'Pretend friend' : null,
        person.m ? 'Muted' : null,
    ].filter(Boolean);
    const manageable = host && !you && person.r !== 'h' && !person.sim;
    return (
        <li className="border-b border-line py-2 last:border-b-0">
            <div className="flex min-h-[48px] items-center gap-3">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: partyColor(person.k) }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
                        {person.s ? <Crown size={14} strokeWidth={1.75} className="shrink-0 text-gold-600" aria-hidden="true" /> : null}
                        <span className="truncate">{person.n}{you ? ' (you)' : ''}</span>
                    </span>
                    {tags.length ? <span className="block text-xs text-muted">{tags.join(' · ')}</span> : null}
                </span>
                {manageable && !confirming ? (
                    <span className="flex shrink-0 gap-1">
                        <button
                            type="button"
                            onClick={() => onMute(person.p, !person.m)}
                            aria-label={`${person.m ? 'Unmute' : 'Mute'} ${person.n}`}
                            className="press inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-ink/5 hover:text-ink"
                        >
                            {person.m ? <Mic size={18} strokeWidth={1.75} aria-hidden="true" /> : <MicOff size={18} strokeWidth={1.75} aria-hidden="true" />}
                        </button>
                        <button
                            type="button"
                            onClick={() => onAskRemove(person.p)}
                            aria-label={`Remove ${person.n} from the party`}
                            className="press inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-ink/5 hover:text-danger"
                        >
                            <UserMinus size={18} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                    </span>
                ) : null}
            </div>
            {confirming ? (
                <div className="mb-1 ml-6 rounded-2xl border border-line-strong p-3" role="group" aria-label={`Remove ${person.n}`}>
                    <p className="m-0 text-sm font-semibold text-ink">Remove {person.n}? They can&apos;t rejoin this party.</p>
                    <div className="mt-2 flex gap-2">
                        <Button variant="secondary" className="flex-1" onClick={onCancel}>Cancel</Button>
                        <Button variant="primary" className="flex-1" onClick={() => onRemove(person.p)}>Remove</Button>
                    </div>
                </div>
            ) : null}
        </li>
    );
}

/**
 * PartyPeopleSheet({ open, onClose, people, meId, isHost, reduced, effectsHidden,
 *                    singing, onToggleEffects, onLeave, onMute, onRemove, onSing, onEnd })
 *
 * "Live · 6" opens this: who is here, "Hide party effects", Leave. The host also
 * gets Mute and Remove on each guest, Sing together (synced lyrics after 3-2-1)
 * and End the party (asks once). `people` are protocol participants
 * { p, n, r, s, k, m?, sim? }; `reduced` means the device asks for reduced
 * motion, where effects are already off.
 */
export default function PartyPeopleSheet({ open, onClose, people, meId, isHost, reduced, effectsHidden, singing, onToggleEffects, onLeave, onMute, onRemove, onSing, onEnd }) {
    const titleId = useId();
    const [removing, setRemoving] = useState(null);
    const [ending, setEnding] = useState(false);
    const offNow = reduced || effectsHidden;

    const close = () => {
        setRemoving(null);
        setEnding(false);
        onClose();
    };

    return (
        <Sheet open={open} onClose={close} labelledBy={titleId} size="sm" closeLabel="Close">
            <div className="pb-2 pt-1">
                <h2 id={titleId} className="m-0 pr-10 font-display text-display-m text-ink">
                    <PartyPopper size={22} strokeWidth={1.75} className="mr-2 inline-block align-[-3px] text-gold-600" aria-hidden="true" />
                    Live party · {people.length}
                </h2>
                <ul className="m-0 mt-3 list-none p-0" aria-label="People here">
                    {people.map((person) => (
                        <Row
                            key={person.p}
                            person={person}
                            meId={meId}
                            host={isHost}
                            confirming={removing === person.p}
                            onAskRemove={setRemoving}
                            onCancel={() => setRemoving(null)}
                            onMute={onMute}
                            onRemove={(p) => {
                                setRemoving(null);
                                onRemove(p);
                            }}
                        />
                    ))}
                </ul>

                {isHost ? (
                    <div className="mt-3 flex flex-col gap-2">
                        <Button variant="secondary" fullWidth disabled={singing} onClick={() => { onSing(); close(); }} leading={<Music2 size={18} strokeWidth={1.75} aria-hidden="true" />}>
                            {singing ? 'Singing together…' : 'Sing together'}
                        </Button>
                        {ending ? (
                            <div className="rounded-2xl border border-line-strong p-3" role="group" aria-label="End the party">
                                <p className="m-0 text-sm font-semibold text-ink">End the party for everyone?</p>
                                <div className="mt-2 flex gap-2">
                                    <Button variant="secondary" className="flex-1" onClick={() => setEnding(false)}>Keep going</Button>
                                    <Button variant="primary" className="flex-1" onClick={() => { onEnd(); close(); }}>End party</Button>
                                </div>
                            </div>
                        ) : (
                            <Button variant="secondary" fullWidth onClick={() => setEnding(true)}>End the party</Button>
                        )}
                    </div>
                ) : null}

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
                    <span className="min-w-0">
                        <span id={`${titleId}-fx`} className="block text-[15px] font-semibold text-ink">Hide party effects</span>
                        <span className="block text-xs text-muted">
                            {reduced ? 'Off already: your device asks for less motion.' : 'No pointers, emoji or confetti. You still see who is here.'}
                        </span>
                    </span>
                    <Switch checked={offNow} onChange={onToggleEffects} labelledBy={`${titleId}-fx`} disabled={reduced} />
                </div>

                <Button variant="secondary" fullWidth className="mt-3" onClick={() => { onLeave(); close(); }} leading={<LogOut size={18} strokeWidth={1.75} aria-hidden="true" />}>
                    Leave the party
                </Button>
            </div>
        </Sheet>
    );
}
