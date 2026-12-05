'use client';

/**
 * Pop-up card (VIP opening), "paper theatre": cream cardstock that opens like a
 * real pop-up card. Tap: the cover swings back and five paper layers (bunting,
 * balloons, the cake, the name on a letter-per-flag banner, confetti) fold up
 * from the floor with soft shadows. The hero keeps the little diorama on the
 * open card, its layers shifting a few px against each other as the phone tilts.
 *
 * Reduced motion ('still'): the closed cover crossfades (the host's 400 ms) and
 * the hero is the standing diorama, level. Lite: radial-ellipse shadows
 * instead of blurred silhouettes.
 *
 * Budgets (gzip): <= 10 KB JS, <= 3 KB CSS, <= 2 KB poster CSS.
 * Loaded by EditionHost via registry.js.
 */

import { TiltChip } from '../EditionHost';
import { EDITION_HINTS } from '../registry';
import { POPUP_OPEN_MS, PopupGate, PopupHero } from './PopupCard';

function PopupGateExtras() {
    return <TiltChip>Tilt to look around</TiltChip>;
}

const popup = {
    id: 'popup',
    hint: EDITION_HINTS.popup,
    needs: 'sensors',
    maxOpenMs: POPUP_OPEN_MS + 150,
    Gate: PopupGate,
    GateExtras: PopupGateExtras,
    Hero: PopupHero,
};

export default popup;
