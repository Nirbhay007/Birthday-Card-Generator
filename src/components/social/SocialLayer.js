'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { PARTY_LIVE, REACTIONS_LIVE } from '@/lib/features';

// Each feature is its own chunk: a card with neither loads nothing past this shell.
const ReactionFlow = dynamic(() => import('./reaction/ReactionFlow'), { ssr: false });
const PartyLayer = dynamic(() => import('./party/PartyLayer'), { ssr: false });

// If the party chunk is slow or never answers, the reaction ask is not held for good.
const ASK_HOLD_MS = 4000;

/**
 * SocialLayer({ page, stage, recipientView, ownerView, partyGuest, simulated, clockOffset, dockH })
 *
 * The one mount point for "Their reaction" and the live party room, placed by
 * BirthdayExperience after its audio. Render it only when the card has one of
 * them: `page.reactionAsk || page.party`, or a rehearsal / demo of a plan that
 * does (`simulated`). `stage` is 'countdown' | 'gate' | 'open'.
 *
 *   recipientView  a real recipient: the reaction ask and the party's gate line
 *   ownerView      the creator (rehearsal or their own card): a "Preview: ..."
 *                  note for the reaction, and "Join as host" for the party
 *   partyGuest     opened through ?party=1: the join sheet. Never a recipient
 *   simulated      rehearsal or demo: pretend friends, nothing recorded or sent
 *   clockOffset    server minus device time, ms
 *   dockH          the creator dock's height in px, so floating buttons clear it
 *
 * The gate shows at most one ask: friends already live win over the reaction
 * ask. The reaction flow stays mounted across stages (the camera and the clip
 * outlive the gate).
 */
export default function SocialLayer({ page, stage, recipientView = false, ownerView = false, partyGuest = false, simulated = false, clockOffset = 0, dockH = 0 }) {
    const reactionOn = REACTIONS_LIVE && !!page.reactionAsk && (recipientView || ownerView || simulated);
    const partyOn = PARTY_LIVE && (!!page.party || simulated) && (recipientView || partyGuest || ownerView || simulated);

    // Until the party layer has looked for friends, it holds the gate's ask.
    const [partyAsk, setPartyAsk] = useState(partyOn && recipientView);
    useEffect(() => {
        if (!partyAsk) return undefined;
        const timer = window.setTimeout(() => setPartyAsk(false), ASK_HOLD_MS);
        return () => window.clearTimeout(timer);
    }, [partyAsk]);

    return (
        <>
            {reactionOn ? <ReactionFlow page={page} stage={stage} preview={!recipientView} holdAsk={partyAsk} /> : null}
            {partyOn ? (
                <PartyLayer
                    page={page}
                    stage={stage}
                    recipientView={recipientView}
                    ownerView={ownerView}
                    partyGuest={partyGuest}
                    simulated={simulated}
                    clockOffset={clockOffset}
                    dockH={dockH}
                    onGateAsk={setPartyAsk}
                />
            ) : null}
        </>
    );
}
