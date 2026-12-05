'use client';

import { useId, useRef, useState } from 'react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import { formatWhen } from './partyUtils';

const MIN = 2;
const MAX = 20;

const ERRORS = {
    length: `Use ${MIN} to ${MAX} characters.`,
    chars: 'Use letters, numbers and spaces only, and no links or phone numbers.',
    blocked: 'Please pick a different name.',
    closed: 'The party is not open right now.',
    off: 'This card has no live party.',
    full: 'The party is full (20 people).',
    network: 'No connection. Check your internet and try again.',
    unavailable: "Live party isn't available on this connection. The card still works.",
    failed: 'We could not join just now. Try again in a moment.',
};

function JoinForm({ initialName, busy, error, opensAt, canJoin, onJoin, titleId }) {
    const [name, setName] = useState(initialName || '');
    const [local, setLocal] = useState('');
    const inputRef = useRef(null);
    const errorId = useId();
    const message = local || (error ? ERRORS[error] || ERRORS.failed : '');

    const submit = (event) => {
        event.preventDefault();
        const clean = name.replace(/\s+/g, ' ').trim();
        const length = [...clean].length;
        if (length < MIN || length > MAX) {
            setLocal(ERRORS.length);
            inputRef.current?.focus();
            return;
        }
        setLocal('');
        onJoin(clean);
    };

    return (
        <form onSubmit={submit} className="pb-2 pt-1" noValidate>
            <h2 id={titleId} className="m-0 pr-10 font-display text-display-m text-ink">Join the live party</h2>
            <p className="m-0 mt-2 text-[15px] leading-snug text-muted">Your name shows to everyone here. No camera or mic.</p>
            <label htmlFor="bgen-party-name" className="mt-4 block text-sm font-semibold text-ink">Your name</label>
            <input
                ref={inputRef}
                id="bgen-party-name"
                value={name}
                onChange={(event) => {
                    setName(event.target.value);
                    setLocal('');
                }}
                maxLength={MAX + 4}
                autoComplete="given-name"
                autoCapitalize="words"
                enterKeyHint="go"
                aria-invalid={message ? true : undefined}
                aria-describedby={message ? errorId : undefined}
                className="mt-1.5 h-[52px] w-full rounded-xl border border-line-strong bg-surface px-4 text-base text-ink placeholder:text-subtle focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            />
            {message ? <p id={errorId} role="alert" className="m-0 mt-2 text-sm font-medium text-danger">{message}</p> : null}
            {!canJoin && opensAt ? (
                <p className="m-0 mt-3 text-sm text-muted" role="status">
                    The party opens {formatWhen(opensAt)}. Keep this page open and you can join then.
                </p>
            ) : null}
            <Button type="submit" variant="primary" size="lg" fullWidth className="mt-4" loading={busy} disabled={!canJoin}>
                Join the party
            </Button>
        </form>
    );
}

/**
 * PartyJoinSheet({ open, onClose, initialName, busy, error, opensAt, canJoin, onJoin })
 *
 * "Join the live party" for a guest who opened the party link: a name, and the
 * promise that it is the only thing shared (no camera, no mic). `initialName`
 * is this device's saved name. `error` is the join call's refusal ('blocked',
 * 'chars', 'length', 'closed', ...). While the room is not open yet
 * (`canJoin` false) the button waits and the sheet says when it opens.
 */
export default function PartyJoinSheet({ open, onClose, ...rest }) {
    const titleId = useId();
    return (
        <Sheet open={open} onClose={onClose} labelledBy={titleId} size="sm" closeLabel="Close">
            <JoinForm titleId={titleId} {...rest} />
        </Sheet>
    );
}
