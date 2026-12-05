'use client';

import { useEffect, useState } from 'react';
import { fetchPassStatus, readStoredPass } from '@/lib/passClient';
import { PASS_STORAGE_KEY } from '@/lib/passKey';

/**
 * usePassHolder() → { phase, key, summary, refresh(next?) }
 *
 * Does this browser hold a Birthday Pass, and is it still good? Reads the key
 * saved by /pass (localStorage) and asks GET /api/pass/status once per page
 * view (shared by every component that asks). Used by the upgrade sheet to
 * offer "Use my Birthday Pass" instead of a payment.
 *
 *   phase 'checking'  not read yet (server render, first paint)
 *         'none'      no key here, or the server says it is not an active pass
 *         'ok'        summary = { valid, expired, expiresAt, used, limit, remaining, cards }
 *         'retry'     the server could not answer: the key is kept, nothing is claimed
 *
 * A key that arrives from another tab (bought on /pass in a second tab) is
 * picked up through the 'storage' event.
 */

let shared = { key: '', promise: null, result: null };

function lookup(key) {
    if (shared.key === key && shared.promise) return shared.promise;
    shared = { key, result: null, promise: null };
    shared.promise = fetchPassStatus(key).then((result) => {
        if (shared.key === key) shared.result = result;
        return result;
    });
    return shared.promise;
}

/** Forget the cached status (after a redeem or a purchase) so the next read is fresh. */
export function resetPassHolderCache() {
    shared = { key: '', promise: null, result: null };
}

export function usePassHolder() {
    const [state, setState] = useState({ phase: 'checking', key: '', summary: null });
    const [nonce, setNonce] = useState(0);

    useEffect(() => {
        let alive = true;
        // No key resolves 'invalid' without a request (fetchPassStatus checks the shape first).
        const key = readStoredPass();
        lookup(key).then((result) => {
            if (!alive) return;
            if (result.state === 'ok') setState({ phase: 'ok', key, summary: result.status });
            else if (result.state === 'retry') setState({ phase: 'retry', key, summary: null });
            else setState({ phase: 'none', key: '', summary: null });
        });
        return () => { alive = false; };
    }, [nonce]);

    useEffect(() => {
        const onStorage = (e) => {
            if (e.key === PASS_STORAGE_KEY) {
                resetPassHolderCache();
                setNonce((n) => n + 1);
            }
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    return {
        ...state,
        refresh: () => {
            resetPassHolderCache();
            setNonce((n) => n + 1);
        },
    };
}

export default usePassHolder;
