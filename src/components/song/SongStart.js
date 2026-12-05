'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import SongSheet from './SongSheet';
import Button from '@/components/ui/Button';
import { track } from '@/lib/track';
import './song-player.css';

const TOKEN_PREFIX = 'bgen_edit_token_';
const CARD_ID_RE = /^[a-z0-9]{20,40}$/i;
const MAX_CARDS = 6;

/** The cards this phone made (it holds a key for each), as ids. */
function ownedCardIds() {
    const ids = [];
    try {
        for (let i = 0; i < window.localStorage.length; i += 1) {
            const key = window.localStorage.key(i) || '';
            const id = key.startsWith(TOKEN_PREFIX) ? key.slice(TOKEN_PREFIX.length) : '';
            if (CARD_ID_RE.test(id) && !ids.includes(id)) ids.push(id);
        }
    } catch { }
    return ids.slice(0, MAX_CARDS);
}

async function describeCard(id) {
    try {
        const token = window.localStorage.getItem(`${TOKEN_PREFIX}${id}`) || '';
        const res = await fetch(`/api/songs?cardId=${encodeURIComponent(id)}`, { cache: 'no-store', headers: { 'x-edit-token': token } });
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (!data?.success) return null;
        return { id, name: data.card?.recipientName || '', from: data.card?.senderName || '', hasSong: data.song?.status === 'paid' };
    } catch {
        return null;
    }
}

/**
 * SongStart({ tone = 'room', label = 'Start their song', className })
 *
 * The "Start their song" button of /songs. A song lives on a card, so it asks
 * which card: the cards this phone made are found from the keys it holds
 * (localStorage bgen_edit_token_<id>) and named by the card's own recipient.
 * One card goes straight to its studio; several are listed; none says to make
 * the card first (free) and links to the create form with ?song=1, which sends
 * the new card on to the studio.
 *   tone  'room' (cream button on the midnight hero) | 'paper' (the site's primary button)
 * Lands on /songs/studio/<cardId>?from=landing. Nothing is sent until the tap.
 */
export default function SongStart({ tone = 'room', label = 'Start their song', className = '' }) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [phase, setPhase] = useState('loading');
    const [cards, setCards] = useState([]);
    const runRef = useRef(0);

    const start = async () => {
        track('cta_click', { label: 'songs_start' });
        const run = ++runRef.current;
        const ids = ownedCardIds();
        if (!ids.length) {
            setPhase('none');
            setOpen(true);
            return;
        }
        setPhase('loading');
        setOpen(true);
        const found = (await Promise.all(ids.map(describeCard))).filter(Boolean);
        if (run !== runRef.current) return;
        if (found.length === 1) {
            router.push(`/songs/studio/${found[0].id}?from=landing`);
            return;
        }
        setCards(found);
        setPhase(found.length ? 'list' : 'none');
    };

    const close = () => {
        runRef.current += 1;
        setOpen(false);
    };

    const trailing = <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />;

    return (
        <>
            {tone === 'paper' ? (
                <Button size="lg" onClick={start} trailing={trailing} className={className} data-song-start="">{label}</Button>
            ) : (
                <button type="button" onClick={start} className={`sg-btn sg-btn-primary sg-btn-big ${className}`.trim()} data-song-start="">
                    {label}
                    {trailing}
                </button>
            )}

            <SongSheet open={open} onClose={close} labelledBy="songs-start-title" closeLabel="Close">
                {phase === 'loading' ? (
                    <div className="sg-start-wait" role="status">
                        <LoaderCircle size={22} strokeWidth={2} aria-hidden="true" className="sg-spin" />
                        <h2 id="songs-start-title" className="sg-sheet-title">Finding your cards…</h2>
                    </div>
                ) : null}

                {phase === 'none' ? (
                    <>
                        <h2 id="songs-start-title" className="sg-sheet-title">Make their card first</h2>
                        <p className="sg-sheet-lede">A song lives on a card, so the card comes first. It is free to make, and you add the song right after.</p>
                        <div className="sg-start-actions">
                            <Link href="/?song=1#create" className="sg-btn sg-btn-primary sg-btn-block" onClick={() => track('cta_click', { label: 'songs_make_card' })}>
                                Make a card
                                {trailing}
                            </Link>
                        </div>
                    </>
                ) : null}

                {phase === 'list' ? (
                    <>
                        <h2 id="songs-start-title" className="sg-sheet-title">Which card is it for?</h2>
                        <ul className="sg-start-list">
                            {cards.map((card) => (
                                <li key={card.id}>
                                    <Link href={`/songs/studio/${card.id}?from=landing`} className="sg-start-card">
                                        <span>
                                            <strong>{card.name || 'Birthday card'}</strong>
                                            {card.from || card.hasSong ? (
                                                <small>{[card.from ? `From ${card.from}` : '', card.hasSong ? 'Has a song' : ''].filter(Boolean).join(' · ')}</small>
                                            ) : null}
                                        </span>
                                        {trailing}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        <Link href="/?song=1#create" className="sg-linkbtn sg-start-new">Make a new card instead</Link>
                    </>
                ) : null}
            </SongSheet>
        </>
    );
}

export { SongStart };
