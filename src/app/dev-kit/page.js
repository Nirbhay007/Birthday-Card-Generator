'use client';

/**
 * /dev-kit — the foundation playground (WP0). Development only: production
 * renders the 404 page, and the page is noindex either way.
 *
 * Wave-1 packages and QA use it for visual checks of every primitive at
 * 375px and 1280px, with and without reduced motion.
 */
import { useRef, useState } from 'react';
import { notFound } from 'next/navigation';
import { ArrowRight, Gift, Globe2, MapPin, MessageCircle, Sparkles } from 'lucide-react';

import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import Sheet from '@/components/ui/Sheet';
import StickyActionBar from '@/components/ui/StickyActionBar';
import { toast } from '@/components/ui/toast';
import Segmented from '@/components/ui/Segmented';
import Skeleton from '@/components/ui/Skeleton';
import { Price, PriceToggle } from '@/components/ui/Price';
import CountUp from '@/components/ui/CountUp';
import PageTransition from '@/components/ui/PageTransition';
import VoiceRecorder from '@/components/ui/VoiceRecorder';
import CardPreview from '@/components/card-preview/CardPreview';
import LooksKit from './LooksKit';
import PlanCard from '@/components/pricing/PlanCard';
import PlanFeatureMatrix from '@/components/pricing/PlanFeatureMatrix';
import TrustRow from '@/components/pricing/TrustRow';
import { celebrate, haptic } from '@/lib/motion';
import { useInView } from '@/hooks/useInView';
import { PLANS, groupSplit } from '@/lib/pricing';

const VARIANTS = ['primary', 'secondary', 'ghost', 'vip', 'velvet', 'whatsapp'];
const SIZES = ['md', 'lg'];
const PREVIEW_SIZES = ['thumb', 'tile', 'sm', 'md', 'phone', 'lg'];
const PREVIEW_MODES = ['gift', 'reveal', 'cake', 'full'];
const PREVIEW_THEMES = ['fun', 'royal', 'midnight', 'neon'];
const PHOTOS = Array.from({ length: 5 }, () => '/sample-memory.jpg');
const SAMPLE_MESSAGE = 'Happy birthday to the person who makes every ordinary day feel like a festival. Stay wild, stay kind.';
const TIER_FOR = { vip: 'card_vip', premiere: 'card_premiere', group: 'group_card', universe: 'universe' };

function Section({ id, title, children, velvet = false, note }) {
    return (
        <section id={id} aria-labelledby={`${id}-title`} className={velvet ? 'room-velvet rounded-card px-4 py-8 md:px-8' : 'py-2'}>
            <h2 id={`${id}-title`} className="font-display text-display-m">{title}</h2>
            {note ? <p className={velvet ? 'mt-1 text-sm text-velvet-muted' : 'mt-1 text-sm text-muted'}>{note}</p> : null}
            <div className="mt-5">{children}</div>
        </section>
    );
}

function Label({ children, velvet = false }) {
    return <p className={velvet ? 'eyebrow-velvet mb-2' : 'mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-subtle'}>{children}</p>;
}

function Chip({ children }) {
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/80 px-2.5 py-1 text-[11px] font-semibold text-white">
            {children}
        </span>
    );
}

export default function DevKitPage() {
    if (process.env.NODE_ENV === 'production') notFound();

    const [sheet, setSheet] = useState(null); // null | 'paper' | 'velvet' | 'velvet-lg' | 'paper-sm'
    const [seg, setSeg] = useState('free');
    const [segSm, setSegSm] = useState('in');
    const [segVelvet, setSegVelvet] = useState('premiere');
    const [voice, setVoice] = useState(null);
    const [voiceVelvet, setVoiceVelvet] = useState(null);
    const [loading, setLoading] = useState(false);
    const [inview, setInview] = useState(false);
    const [sheen, setSheen] = useState(false);
    const nameRef = useRef(null);
    const plansRef = useRef(null);
    const plansInView = useInView(plansRef, { threshold: 0.25 });

    return (
        <PageTransition>
            <meta name="robots" content="noindex, nofollow" />
            <main className="mx-auto flex max-w-6xl flex-col gap-12 px-4 pb-0 pt-10 md:px-8">
                <header>
                    <p className="eyebrow">Foundation · WP0</p>
                    <h1 className="mt-2 font-display text-display-l text-balance">BirthdayGen dev kit</h1>
                    <p className="mt-3 max-w-2xl text-body-l text-muted text-pretty">
                        Every shared primitive in one place. Check it at 375px and 1280px, and again with reduced motion on.
                    </p>
                </header>

                <Section id="tokens" title="Tokens and utilities">
                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                        <div>
                            <Label>Type scale</Label>
                            <p className="font-display text-display-xl">Display XL</p>
                            <p className="font-display text-display-l">Display L</p>
                            <p className="font-display text-display-m">Display M</p>
                            <p className="font-display text-price tabular">
                                <Price tier="card_premiere" />
                            </p>
                            <p className="text-body-l">Body L: warm and plain, second person.</p>
                            <p className="text-micro text-subtle">Micro: meta text only</p>
                            <p className="eyebrow mt-2">Eyebrow on paper</p>
                        </div>
                        <div>
                            <Label>Colours</Label>
                            <div className="grid grid-cols-4 gap-2 text-[11px]">
                                {[
                                    ['bg-paper border border-line', 'paper'],
                                    ['bg-paper-2', 'paper-2'],
                                    ['bg-surface border border-line', 'surface'],
                                    ['bg-ink text-white', 'ink'],
                                    ['bg-ink-2 text-white', 'ink-2'],
                                    ['bg-muted text-white', 'muted'],
                                    ['bg-subtle text-white', 'subtle'],
                                    ['bg-brand-600 text-white', 'brand-600'],
                                    ['bg-flame', 'flame'],
                                    ['bg-velvet text-velvet-ink', 'velvet'],
                                    ['bg-velvet-2 text-velvet-ink', 'velvet-2'],
                                    ['bg-velvet-3 text-velvet-ink', 'velvet-3'],
                                    ['bg-gold-200', 'gold-200'],
                                    ['bg-gold-400', 'gold-400'],
                                    ['bg-gold-600 text-white', 'gold-600'],
                                    ['bg-gold-soft text-gold-800', 'gold-soft'],
                                    ['bg-success text-white', 'success'],
                                    ['bg-danger text-white', 'danger'],
                                    ['bg-whatsapp', 'whatsapp'],
                                    ['bg-ink/90 text-white', 'ink/90'],
                                ].map(([cls, label]) => (
                                    <span key={label} className={`flex h-12 items-end rounded-xl p-1.5 font-medium ${cls}`}>{label}</span>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
                        <div>
                            <Label>.press / .hover-lift</Label>
                            <button type="button" className="press hover-lift rounded-card border border-line bg-surface px-5 py-4 text-left">
                                Press me (and hover on desktop)
                            </button>
                        </div>
                        <div>
                            <Label>.skeleton-sheen</Label>
                            <div className="skeleton-sheen flex flex-col gap-2 rounded-2xl" aria-hidden="true">
                                <Skeleton className="h-4 w-2/3" />
                                <Skeleton className="h-4 w-full" />
                                <Skeleton className="h-24 w-full rounded-2xl" />
                            </div>
                        </div>
                        <div>
                            <Label>.snap-rail</Label>
                            <div className="snap-rail -mx-4 px-4 md:mx-0 md:px-0">
                                {PREVIEW_THEMES.concat(['elegant', 'sunset', 'aurora']).map((t) => (
                                    <div key={t} className="snap-item">
                                        <CardPreview size="tile" theme={t} variant="paid" mode="cake" name="Ananya" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </Section>

                <Section id="buttons" title="Button" note="Variants × sizes, loading keeps its width, link and anchor forms.">
                    <div className="flex flex-col gap-4">
                        {SIZES.map((size) => (
                            <div key={size} className="flex flex-wrap items-center gap-3">
                                {VARIANTS.filter((v) => v !== 'velvet').map((variant) => (
                                    <Button key={variant} variant={variant} size={size}>
                                        {variant === 'whatsapp' ? 'Share on WhatsApp' : `${variant} ${size}`}
                                    </Button>
                                ))}
                            </div>
                        ))}
                        <div className="flex flex-wrap items-center gap-3">
                            <Button loading={loading} onClick={() => {
                                setLoading(true);
                                setTimeout(() => setLoading(false), 1600);
                            }}
                            >
                                Upgrade to VIP · <Price tier="card_vip" />
                            </Button>
                            <Button variant="secondary" leading={<Gift size={18} strokeWidth={1.75} aria-hidden="true" />}>With leading icon</Button>
                            <Button variant="ghost" trailing={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />}>With trailing icon</Button>
                            <Button as="link" href="/dev-kit#plans" variant="secondary">next/link</Button>
                            <Button as="a" href="#buttons" variant="ghost">Anchor</Button>
                            <Button disabled>Disabled</Button>
                            <Button loading variant="vip">Loading vip</Button>
                        </div>
                        <div className="room-velvet flex flex-wrap items-center gap-3 rounded-card p-5">
                            <Button variant="vip" size="lg">Unlock everything for <Price tier="universe" /></Button>
                            <Button variant="velvet">Maybe later</Button>
                            <Button variant="velvet" size="lg" loading>Velvet loading</Button>
                            <Button variant="whatsapp" leading={<MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" />}>Share to WhatsApp</Button>
                        </div>
                        <Button fullWidth size="lg">Full width primary</Button>
                    </div>
                </Section>

                <Section id="spinner" title="FlameSpinner">
                    <div className="flex flex-wrap items-center gap-6">
                        <FlameSpinner tone="brand" size={16} label="Loading" />
                        <FlameSpinner tone="ink" size={24} />
                        <FlameSpinner tone="gold" size={32} />
                        <span className="room-velvet inline-flex rounded-xl p-3"><FlameSpinner tone="velvet" size={32} /></span>
                        <span className="room-velvet inline-flex rounded-xl p-3"><FlameSpinner tone="gold" size={24} /></span>
                    </div>
                </Section>

                <Section id="sheet" title="Sheet" note="Bottom sheet below 768px (drag the handle down), centred dialog from 768px.">
                    <div className="flex flex-wrap gap-3">
                        <Button variant="secondary" onClick={() => setSheet('paper')} data-testid="open-paper-sheet">Open paper sheet</Button>
                        <Button variant="secondary" onClick={() => setSheet('velvet')} data-testid="open-velvet-sheet">Open velvet sheet</Button>
                        <Button variant="ghost" onClick={() => setSheet('paper-sm')}>Small sheet</Button>
                        <Button variant="ghost" onClick={() => setSheet('velvet-lg')}>Large velvet sheet</Button>
                    </div>
                </Section>

                <Section id="toasts" title="Toast">
                    <div className="flex flex-wrap gap-3">
                        <Button variant="secondary" onClick={() => toast({ title: 'Link copied', description: 'Paste it into WhatsApp.' })}>Neutral</Button>
                        <Button variant="secondary" onClick={() => toast({ title: 'VIP Activated Successfully!', tone: 'success' })}>Success</Button>
                        <Button variant="secondary" onClick={() => toast({ title: 'Upload failed', description: 'Check your connection and try again.', tone: 'error' })}>Error</Button>
                        <Button
                            variant="secondary"
                            onClick={() => toast({
                                title: 'Photo removed',
                                action: { label: 'Undo', onClick: () => toast({ title: 'Restored', tone: 'success' }) },
                                durationMs: 6000,
                            })}
                        >
                            With action
                        </Button>
                        <Button variant="ghost" onClick={() => toast({ title: 'See plans', action: { label: 'Open', href: '#plans' } })}>Link action</Button>
                    </div>
                </Section>

                <Section id="segmented" title="Segmented" note="CSS-only highlight; arrow keys move the selection.">
                    <div className="flex flex-col gap-4">
                        <Segmented
                            ariaLabel="Preview plan"
                            value={seg}
                            onChange={setSeg}
                            options={[
                                { value: 'free', label: 'Free' },
                                { value: 'vip', label: 'VIP' },
                                { value: 'premiere', label: 'Premiere' },
                            ]}
                            className="max-w-md"
                        />
                        <Segmented
                            ariaLabel="Currency"
                            size="sm"
                            value={segSm}
                            onChange={setSegSm}
                            options={[
                                { value: 'in', label: 'India', icon: MapPin },
                                { value: 'intl', label: 'Worldwide', icon: Globe2 },
                            ]}
                            className="max-w-xs"
                        />
                        <div className="room-velvet rounded-card p-4">
                            <Segmented
                                ariaLabel="Compare"
                                tone="velvet"
                                value={segVelvet}
                                onChange={setSegVelvet}
                                options={[
                                    { value: 'vip', label: 'VIP' },
                                    { value: 'premiere', label: 'Premiere' },
                                    { value: 'group', label: 'Group' },
                                ]}
                                className="max-w-md"
                            />
                        </div>
                    </div>
                </Section>

                <Section id="price" title="Price and PriceToggle" note="INR in server HTML; switches to your region after mount.">
                    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-10">
                        <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1 text-[15px]">
                            {['card_vip', 'card_premiere', 'group_card', 'universe'].map((tier) => (
                                <div key={tier} className="contents">
                                    <dt className="text-muted">{tier}</dt>
                                    <dd className="font-semibold"><Price tier={tier} /></dd>
                                </div>
                            ))}
                            <dt className="text-muted">vip → premiere</dt>
                            <dd className="font-semibold"><Price tier="card_premiere" upgradeFrom="vip" /></dd>
                            <dt className="text-muted">vip → group</dt>
                            <dd className="font-semibold"><Price tier="group_card" upgradeFrom="vip" /></dd>
                            <dt className="text-muted">premiere → vip</dt>
                            <dd className="font-semibold"><Price tier="card_vip" upgradeFrom="premiere" /></dd>
                        </dl>
                        <div className="flex flex-col gap-2">
                            <PriceToggle />
                            <div className="room-velvet rounded-xl px-4"><PriceToggle tone="velvet" /></div>
                        </div>
                    </div>
                </Section>

                <Section id="countup" title="CountUp">
                    <div className="flex flex-wrap gap-10 font-display text-display-l">
                        <CountUp to={1963} />
                        <CountUp to={125000} durationMs={1600} />
                        <CountUp to={99} format={(n) => `${Math.round(n)}%`} />
                    </div>
                </Section>

                <Section id="voice" title="VoiceRecorder" note="Mic permission, live levels, 60s cap. No file input.">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <VoiceRecorder value={voice} onChange={setVoice} />
                        <div className="room-velvet rounded-card p-4">
                            <VoiceRecorder value={voiceVelvet} onChange={setVoiceVelvet} tone="velvet" maxSeconds={15} />
                        </div>
                    </div>
                </Section>

                <Section id="motion" title="Motion helpers" note="celebrate() is a no-op under reduced motion; haptic() needs Android.">
                    <div className="flex flex-wrap gap-3">
                        {['gift', 'candles', 'created', 'paid', 'secret', 'small'].map((kind) => (
                            <Button
                                key={kind}
                                variant="secondary"
                                leading={<Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />}
                                onClick={(e) => {
                                    haptic('tap');
                                    celebrate(kind, { el: e.currentTarget });
                                }}
                            >
                                {kind}
                            </Button>
                        ))}
                    </div>
                    <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2" data-inview={inview ? 'true' : 'false'}>
                        <div>
                            <Label>.gold-ignite (toggle data-inview)</Label>
                            <div className="gold-ignite card-velvet p-6 text-velvet-ink">Premiere ring</div>
                            <Button variant="ghost" className="mt-2" onClick={() => setInview((v) => !v)}>
                                {inview ? 'Reset ring' : 'Ignite ring'}
                            </Button>
                        </div>
                        <div>
                            <Label>.sheen-once (toggle .is-on)</Label>
                            <div className={`sheen-once card-velvet p-6 text-velvet-ink ${sheen ? 'is-on' : ''}`}>Lights up</div>
                            <Button variant="ghost" className="mt-2" onClick={() => setSheen((v) => !v)}>
                                {sheen ? 'Reset sheen' : 'Play sheen'}
                            </Button>
                        </div>
                    </div>
                </Section>

                <Section id="previews" title="CardPreview" note="Sizes, modes, free vs paid, ribbons, crown, overlay and a staged scene.">
                    <Label>Sizes (royal, paid, full)</Label>
                    <div className="flex flex-wrap items-end gap-4">
                        {PREVIEW_SIZES.map((size) => (
                            <CardPreview
                                key={size}
                                size={size}
                                theme="royal"
                                variant="paid"
                                name="Ananya"
                                sender="Ravi"
                                age={21}
                                message={SAMPLE_MESSAGE}
                                photos={PHOTOS}
                                crown
                            />
                        ))}
                    </div>

                    {PREVIEW_THEMES.map((theme) => (
                        <div key={theme} className="mt-8">
                            <Label>Modes · {theme} · paid</Label>
                            <div className="flex flex-wrap gap-4">
                                {PREVIEW_MODES.map((mode) => (
                                    <CardPreview
                                        key={mode}
                                        mode={mode}
                                        size="sm"
                                        theme={theme}
                                        variant="paid"
                                        name="Ananya"
                                        sender="Ravi"
                                        message={SAMPLE_MESSAGE}
                                        photos={PHOTOS}
                                    />
                                ))}
                            </div>
                        </div>
                    ))}

                    <div className="mt-8">
                        <Label>Free vs paid (picked royal, 5 photos)</Label>
                        <div className="flex flex-wrap gap-4">
                            <CardPreview theme="royal" variant="free" name="Ananya" sender="Ravi" message={SAMPLE_MESSAGE} photos={PHOTOS} />
                            <CardPreview theme="royal" variant="paid" ribbon="vip" crown name="Ananya" sender="Ravi" message={SAMPLE_MESSAGE} photos={PHOTOS} />
                            <CardPreview
                                theme="midnight"
                                variant="paid"
                                ribbon="premiere"
                                name="Ananya"
                                sender="Ravi"
                                message={SAMPLE_MESSAGE}
                                photos={PHOTOS.slice(0, 2)}
                                overlay={<><Chip>Opens in 04:12:09</Chip><Chip>Voice note</Chip></>}
                            />
                            <CardPreview theme="neon" variant="free" mode="full" name="Kabir" lockedCount={4} photos={PHOTOS.slice(0, 3)} />
                            <CardPreview theme="fun" variant="free" mode="gift" size="md" scene="idle" name="Meera" />
                        </div>
                    </div>
                </Section>

                <LooksKit />

                <Section id="plans" title="PlanCard" velvet note="Every plan in the velvet tone; Premiere emphasised.">
                    <div ref={plansRef} className="grid grid-cols-1 gap-4 md:grid-cols-12" data-inview={plansInView ? 'true' : 'false'}>
                        <div className="md:col-span-3">
                            <PlanCard plan="free" compact priceSlot={<span>Free</span>} cta={<Button variant="velvet" fullWidth>{PLANS.free.ctaLabel}</Button>} />
                        </div>
                        <div className="md:col-span-4">
                            <PlanCard plan="vip" priceSlot={<Price tier="card_vip" />} cta={<Button variant="vip" fullWidth>Upgrade to VIP · <Price tier="card_vip" /></Button>} />
                        </div>
                        <div className="md:col-span-5">
                            <PlanCard
                                plan="premiere"
                                emphasis
                                badge="Recommended for Mom"
                                priceSlot={<Price tier="card_premiere" />}
                                preview={<CardPreview size="sm" theme="midnight" variant="paid" name="Maa" overlay={<Chip>Opens in 04:12:09</Chip>} />}
                                cta={<Button variant="vip" size="lg" fullWidth>Upgrade to Premiere · <Price tier="card_premiere" /></Button>}
                                footnote="You'll make the card first, then unlock in one tap."
                            />
                        </div>
                        <div className="md:col-span-6">
                            <PlanCard
                                plan="group"
                                priceSlot={<Price tier="group_card" />}
                                outcomes={[...PLANS.group.outcomes.slice(0, 4), groupSplit(8, 'IN').label]}
                                cta={<Button variant="vip" fullWidth>Make it a group card · <Price tier="group_card" /></Button>}
                            />
                        </div>
                        <div className="md:col-span-6">
                            <PlanCard plan="universe" headingLevel={4} priceSlot={<Price tier="universe" />} cta={<Button variant="velvet" fullWidth>{PLANS.universe.ctaLabel}</Button>} />
                        </div>
                    </div>
                    <div className="mt-8">
                        <Label velvet>Sheet tone</Label>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                            {['premiere', 'vip', 'group'].map((p) => (
                                <PlanCard
                                    key={p}
                                    plan={p}
                                    tone="sheet"
                                    compact
                                    priceSlot={<Price tier={TIER_FOR[p]} />}
                                    cta={<Button variant={p === 'premiere' ? 'vip' : 'velvet'} fullWidth>{PLANS[p].ctaLabel}</Button>}
                                />
                            ))}
                        </div>
                    </div>
                    <div className="mt-8">
                        <Label velvet>Compare every feature</Label>
                        <PlanFeatureMatrix tone="velvet" />
                    </div>
                    <div className="mt-8">
                        <TrustRow tone="velvet" />
                    </div>
                </Section>

                <Section id="plans-paper" title="PlanCard on paper">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        {['free', 'vip', 'premiere'].map((p) => (
                            <PlanCard
                                key={p}
                                plan={p}
                                tone="paper"
                                emphasis={p === 'premiere'}
                                badge={p === 'premiere' ? 'Recommended' : undefined}
                                priceSlot={p === 'free' ? <span>Free</span> : <Price tier={TIER_FOR[p]} />}
                                cta={<Button variant={p === 'free' ? 'secondary' : 'primary'} fullWidth>{PLANS[p].ctaLabel}</Button>}
                            />
                        ))}
                    </div>
                    <div className="mt-8">
                        <PlanFeatureMatrix tone="paper" highlight="vip" />
                    </div>
                    <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
                        <TrustRow tone="paper" />
                        <TrustRow tone="paper" compact />
                    </div>
                </Section>

                <section aria-label="Sticky action bar demo" className="rounded-card border border-line bg-surface">
                    <div className="px-4 py-6 md:px-8">
                        <h2 className="font-display text-display-m">StickyActionBar</h2>
                        <p className="mt-1 text-sm text-muted">Sticks to the bottom of this container on phones; static from lg.</p>
                        <label htmlFor="devkit-name" className="mt-4 block text-sm font-semibold">Their name</label>
                        <input
                            id="devkit-name"
                            ref={nameRef}
                            className="mt-1 h-[52px] w-full rounded-xl border border-line-strong bg-paper px-4 text-base"
                            placeholder="Ananya"
                        />
                        <div className="mt-4 flex flex-col gap-2" aria-hidden="true">
                            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}
                        </div>
                    </div>
                    <StickyActionBar>
                        <Button variant="ghost" className="shrink-0">Back</Button>
                        <Button fullWidth size="lg">Continue</Button>
                    </StickyActionBar>
                </section>
                <div className="h-8" />
            </main>

            <Sheet
                open={sheet === 'paper' || sheet === 'paper-sm'}
                onClose={() => setSheet(null)}
                labelledBy="devkit-sheet-title"
                describedBy="devkit-sheet-desc"
                size={sheet === 'paper-sm' ? 'sm' : 'md'}
                footer={<Button fullWidth size="lg" onClick={() => setSheet(null)}>Create a free card</Button>}
            >
                <p className="eyebrow">Paper sheet</p>
                <h2 id="devkit-sheet-title" className="mt-1 font-display text-display-m">Make it unforgettable</h2>
                <p id="devkit-sheet-desc" className="mt-2 text-muted">Drag the handle down on a phone, press Escape, or tap outside to close.</p>
                <div className="mt-5 flex flex-col gap-3">
                    <label htmlFor="devkit-sheet-input" className="text-sm font-semibold">Your name</label>
                    <input id="devkit-sheet-input" className="h-[52px] rounded-xl border border-line-strong bg-surface px-4 text-base" placeholder="Ravi" />
                    {Array.from({ length: 4 }, (_, i) => (
                        <p key={i} className="text-[15px] leading-relaxed text-muted">
                            Upgrades apply to this same link, even after you send it. Preview everything free and pay only to unlock.
                        </p>
                    ))}
                </div>
            </Sheet>

            <Sheet
                open={sheet === 'velvet' || sheet === 'velvet-lg'}
                onClose={() => setSheet(null)}
                ariaLabel="Choose a plan"
                tone="velvet"
                size={sheet === 'velvet-lg' ? 'lg' : 'md'}
                closeLabel="Close plans"
            >
                <p className="eyebrow-velvet">Velvet sheet</p>
                <p className="mt-1 font-display text-display-m">Lights down</p>
                <div className="mt-5 flex flex-col gap-3">
                    <PlanCard
                        plan="premiere"
                        tone="sheet"
                        compact
                        emphasis
                        badge="Recommended"
                        priceSlot={<Price tier="card_premiere" />}
                        cta={<Button variant="vip" fullWidth size="lg">Upgrade to Premiere · <Price tier="card_premiere" /></Button>}
                    />
                    <PlanCard plan="vip" tone="sheet" compact priceSlot={<Price tier="card_vip" />} cta={<Button variant="velvet" fullWidth>Upgrade to VIP · <Price tier="card_vip" /></Button>} />
                    <TrustRow tone="velvet" compact />
                    <PriceToggle tone="velvet" />
                </div>
            </Sheet>
        </PageTransition>
    );
}
