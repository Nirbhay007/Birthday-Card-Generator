'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { fetchPassStatus, forgetPass, passUrl, readStoredPass } from '@/lib/passClient';
import { track } from '@/lib/track';
import PassBuyer from './PassBuyer';
import PassHolder from './PassHolder';
import { resetPassHolderCache } from './usePassHolder';

/**
 * PassExperience({ initialKey, cardId })
 *
 * The client side of /pass. Which view shows:
 *   no key anywhere                    the buyer view (offer, checkout)
 *   a key (URL first, else this phone) the holder view, once the server has
 *                                      confirmed it is an active pass
 *   a key the server says is not a pass
 *                                      the buyer view with a plain note (a
 *                                      refunded or mistyped link), and a saved
 *                                      key that is no longer a pass is dropped
 *   the server cannot answer           a retry panel; the key is kept
 *
 * The key comes from the URL (?key=, the emailed link) or localStorage. Server
 * HTML never carries it: this page never touches the database itself; status
 * comes from GET /api/pass/status (rate limited, no-store).
 *
 * A purchase made here swaps the URL for the private link (so a reload shows
 * the holder view) and shows the "ready" state once.
 */

const subscribeStorage = (onChange) => {
    window.addEventListener('storage', onChange);
    return () => window.removeEventListener('storage', onChange);
};

export default function PassExperience({ initialKey = '', cardId = '' }) {
    // '' on the server and during hydration, then this phone's saved key.
    const stored = useSyncExternalStore(subscribeStorage, readStoredPass, () => '');
    const [bought, setBought] = useState({ key: '', testMode: false });
    const [nonce, setNonce] = useState(0);
    const [lookup, setLookup] = useState(null);

    const key = bought.key || initialKey || stored;
    const fresh = !!bought.key && bought.key === key;

    useEffect(() => {
        if (!key) return undefined;
        let alive = true;
        fetchPassStatus(key).then((result) => {
            if (!alive) return;
            // A saved key the server calls "not a pass" is a dead end: forget it
            // (never on 'retry': that is no answer about the key).
            if (result.state === 'invalid' && key === readStoredPass()) forgetPass();
            setLookup({ key, result });
        });
        return () => { alive = false; };
    }, [key, nonce]);

    const current = lookup && lookup.key === key ? lookup.result : null;

    // One impression per page view of the offer or the holder's page.
    const phase = !key ? 'buyer' : !current ? 'loading' : current.state === 'ok' ? 'holder' : current.state === 'retry' ? 'retry' : 'buyer';
    useEffect(() => {
        if (phase === 'buyer' || phase === 'holder') track('pass_view', { path: '/pass', label: phase === 'holder' ? 'holder' : 'page' });
    }, [phase]);

    const onBought = useCallback((newKey, { testMode = false } = {}) => {
        resetPassHolderCache();
        setBought({ key: newKey, testMode });
        try {
            window.history.replaceState(null, '', passUrl(newKey, { card: cardId }));
        } catch { }
    }, [cardId]);

    const refresh = useCallback(() => {
        resetPassHolderCache();
        setNonce((n) => n + 1);
    }, []);

    if (phase === 'loading') {
        return (
            <div role="status" className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
                <FlameSpinner size={28} tone="brand" />
                <p className="text-[15px] text-muted">Opening your Birthday Pass…</p>
            </div>
        );
    }

    if (phase === 'retry') {
        return (
            <div role="alert" className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
                <h1 className="font-display text-display-m text-ink">We could not reach your pass</h1>
                <p className="text-[15px] leading-relaxed text-muted text-pretty">
                    This is on our side, not yours. Your link is safe and nothing was changed. Try again in a moment.
                </p>
                <Button variant="primary" onClick={refresh}>Try again</Button>
            </div>
        );
    }

    if (phase === 'holder') {
        return (
            <PassHolder
                passKey={key}
                status={current.status}
                cardId={cardId}
                fresh={fresh}
                testMode={fresh && bought.testMode}
                onUsed={refresh}
                onBought={onBought}
            />
        );
    }

    const note = key && current?.state === 'invalid' && initialKey === key
        ? 'That link is not an active Birthday Pass. If you paid for one, message us your payment ID and we will sort it out.'
        : '';
    return <PassBuyer notice={note} onSuccess={onBought} />;
}
