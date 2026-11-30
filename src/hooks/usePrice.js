'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { detectRegion, getTierPrice, setRegionOverride } from '@/lib/payments';
import { upgradeQuote } from '@/lib/pricing';

/**
 * usePrice() → { region, setRegion, ready, price(tierId), upgrade(tierId, currentPlan) }
 *
 * Region is 'IN' on the server and during hydration (server HTML is always
 * INR), then switches to detectRegion() after mount. Listens for the window
 * event 'bgen:region' (dispatched by PriceToggle / setRegion) and for
 * cross-tab changes to the saved override.
 *
 * price(tierId)   → payments price object { tierId, amount, minor, currency, label, method, ... }
 * upgrade(tierId, currentPlan) → pricing.upgradeQuote() in the current region
 */
export const REGION_EVENT = 'bgen:region';

let cachedRegion = null;

function readRegion() {
    if (cachedRegion === null) cachedRegion = detectRegion();
    return cachedRegion;
}

function subscribe(onChange) {
    if (typeof window === 'undefined') return () => { };
    const refresh = () => {
        cachedRegion = null;
        onChange();
    };
    window.addEventListener(REGION_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
        window.removeEventListener(REGION_EVENT, refresh);
        window.removeEventListener('storage', refresh);
    };
}

const noopSubscribe = () => () => { };

/** Persist a region choice and notify every Price / usePrice on the page. */
export function applyRegion(region) {
    const value = region === 'INTL' ? 'INTL' : 'IN';
    setRegionOverride(value);
    cachedRegion = value;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(REGION_EVENT, { detail: { region: value } }));
    }
    return value;
}

export function usePrice() {
    const region = useSyncExternalStore(subscribe, readRegion, () => 'IN');
    const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);

    const setRegion = useCallback((next) => applyRegion(next), []);
    const price = useCallback((tierId) => getTierPrice(tierId, region), [region]);
    const upgrade = useCallback((tierId, currentPlan = 'free') => upgradeQuote(tierId, currentPlan, region), [region]);

    return useMemo(() => ({ region, setRegion, ready, price, upgrade }), [region, setRegion, ready, price, upgrade]);
}

export default usePrice;
