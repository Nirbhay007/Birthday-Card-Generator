'use client';

/**
 * Holo foil (VIP opening): a collector's card that catches the light as the
 * phone tilts. Tap: it flips to a foil "Happy Birthday" and dissolves into
 * confetti that falls toward the real floor. Shake the phone on the open card
 * and the cake bursts confetti too (never blows the candles).
 *
 * Budgets (gzip): <= 9 KB JS, <= 3 KB CSS, <= 2 KB poster CSS.
 * Loaded by EditionHost via registry.js.
 */

import { useEffect } from 'react';
import { anchorOrigin } from '@/lib/editions/toolkit';
import { onShake, useGravity } from '@/lib/editions/sensors';
import { TiltChip } from '../EditionHost';
import { EDITION_HINTS } from '../registry';
import { FOIL_OPEN_MS, FoilGate, FoilHero } from './FoilCard';
import { burst } from './HoloConfetti';

function FoilGateExtras() {
    return <TiltChip>Tilt to play with the light</TiltChip>;
}

/** Shake → confetti from the cake. Max 5 per visit and 1.2 s apart (sensors.js). */
function FoilEffects({ quality }) {
    const gravity = useGravity();
    useEffect(() => {
        if (quality === 'still') return undefined;
        return onShake(() => {
            burst({
                origin: anchorOrigin('cake') || { x: 0.5, y: 0.62 },
                count: quality === 'lite' ? 60 : 130,
                quality,
                gravity,
                upward: true,
            });
        });
    }, [quality, gravity]);
    return null;
}

const foil = {
    id: 'foil',
    hint: EDITION_HINTS.foil,
    needs: 'sensors',
    maxOpenMs: FOIL_OPEN_MS + 150,
    Gate: FoilGate,
    GateExtras: FoilGateExtras,
    Hero: FoilHero,
    Effects: FoilEffects,
};

export default foil;
