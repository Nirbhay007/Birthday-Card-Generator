'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { track } from '@/lib/track';
import { toBornPayload } from '@/lib/birthData';
import { readEditToken } from '@/components/upsell/useCardCheckout';
import { cn } from '@/lib/utils';
import BirthDataFields from './BirthDataFields';

/** PATCH the card's birth details (null removes them). → the stored client Born, or null. */
async function patchBorn(pageId, born) {
    const token = readEditToken(pageId);
    const res = await fetch(`/api/birthday/${encodeURIComponent(pageId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'x-edit-token': token } : {}) },
        body: JSON.stringify({ born, ...(token ? { editToken: token } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not save. Please try again.');
    return data.page && 'born' in data.page ? data.page.born : born;
}

const keyOf = (form) => JSON.stringify(toBornPayload(form));

/**
 * NightSkyStep({ pageId, initial, age, birthdayDate, tone, onSaved, className })
 *
 * The body of the "sky they were born under" step in the Premiere setup
 * (PremiereSetup step 4): the birth fields plus Save and Remove, which PATCH
 * /api/birthday/{id} `{ born }` with the edit token. Birth details save free
 * like the voice note and show on the card once it is Premiere.
 *   initial       the saved client Born ({ on, time, tz, place } or null)
 *   age           the age they turn (suggests the birth year)
 *   birthdayDate  'YYYY-MM-DD' of the coming birthday (suggests day and month)
 *   tone          'paper' (default) | 'velvet', as PremiereSetup
 *   onSaved(born) the stored client Born after a save, or null after Remove
 * Tracks the owner-only sky_birth_added (label place | noplace).
 */
export default function NightSkyStep({ pageId, initial = null, age = null, birthdayDate = null, tone = 'paper', onSaved, className }) {
    const [form, setForm] = useState(initial);
    const [savedKey, setSavedKey] = useState(initial ? keyOf(initial) : '');
    const [busy, setBusy] = useState('');

    // The saved card arrives after mount (owner data loads late): adopt it
    // while the owner has not started editing.
    const [seen, setSeen] = useState(initial);
    if (initial !== seen) {
        setSeen(initial);
        if (initial && !savedKey && !form) {
            setForm(initial);
            setSavedKey(keyOf(initial));
        }
    }

    const dirty = !!form && keyOf(form) !== savedKey;
    const fieldsTone = tone === 'paper' ? 'light' : 'velvet';

    const save = async () => {
        if (!form || busy) return;
        const payload = toBornPayload(form);
        setBusy('save');
        try {
            const stored = await patchBorn(pageId, payload);
            setSavedKey(JSON.stringify(payload));
            track('sky_birth_added', { label: form.place ? 'place' : 'noplace' });
            toast({ title: 'Birth details saved', description: 'Premiere cards show their sky after the candles.', tone: 'success' });
            onSaved?.(stored);
        } catch (err) {
            toast({ title: 'Not saved', description: err?.message || 'Please try again.', tone: 'error' });
        } finally {
            setBusy('');
        }
    };

    const remove = async () => {
        if (busy) return;
        setBusy('remove');
        try {
            await patchBorn(pageId, null);
            setForm(null);
            setSavedKey('');
            toast({ title: 'Birth details removed', tone: 'success' });
            onSaved?.(null);
        } catch (err) {
            toast({ title: 'Not removed', description: err?.message || 'Please try again.', tone: 'error' });
        } finally {
            setBusy('');
        }
    };

    return (
        <div className={cn('mt-3', className)}>
            <BirthDataFields
                value={form}
                onChange={setForm}
                age={age}
                birthdayDate={birthdayDate}
                tone={fieldsTone}
                showRemove={false}
                disabled={!!busy}
            />
            <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button
                    variant={tone === 'paper' ? 'secondary' : 'velvet'}
                    loading={busy === 'save'}
                    disabled={!dirty || !!busy}
                    onClick={save}
                    leading={!dirty && savedKey ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
                >
                    {!dirty && savedKey ? 'Saved' : savedKey ? 'Save changes' : 'Save birth details'}
                </Button>
                {savedKey ? (
                    <button
                        type="button"
                        onClick={remove}
                        disabled={!!busy}
                        className={cn(
                            'inline-flex min-h-[44px] items-center text-[15px] font-semibold underline underline-offset-4 disabled:opacity-60',
                            tone === 'paper' ? 'text-ink decoration-ink/30 hover:decoration-ink' : 'text-velvet-ink decoration-velvet-muted/60 hover:decoration-velvet-ink',
                        )}
                    >
                        {busy === 'remove' ? 'Removing…' : 'Remove birth details'}
                    </button>
                ) : null}
            </div>
        </div>
    );
}
