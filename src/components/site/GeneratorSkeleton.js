import Skeleton from '@/components/ui/Skeleton';

// Relationship chips: three rows on phones, two from lg (wider column).
const CHIP_ROWS = [
    { chips: ['w-16', 'w-14', 'w-24', 'hidden lg:block w-[72px]', 'hidden lg:block w-[60px]', 'hidden lg:block w-[68px]'] },
    { chips: ['w-[72px]', 'w-[60px]', 'w-[68px]', 'w-14', 'hidden lg:block w-20', 'hidden lg:block w-24'] },
    { chips: ['w-20', 'w-24'], className: 'lg:hidden' },
];

/**
 * GeneratorSkeleton: the generator's placeholder while its lazy chunk loads.
 *
 * Hook-free and server-renderable. It mirrors step 1 of the real create flow
 * (contracts §14: the generator root is min-h-[680px] lg:min-h-[720px]) so
 * hydration does not shift the page: the 56px step strip (phones) or the
 * progress ribbon (lg), the step title, the name field (12px label + 52px
 * input), the relationship chip rows, the birthday row, the sender field and
 * the 56px CTA, plus the phone preview column from lg. One sheen for the lot.
 */
export default function GeneratorSkeleton() {
    return (
        <div role="status" className="skeleton-sheen min-h-[680px] lg:min-h-[720px]">
            <span className="sr-only">Loading the card maker…</span>
            <div className="mx-auto w-full max-w-6xl lg:grid lg:grid-cols-12 lg:items-start lg:gap-10 xl:gap-14" aria-hidden="true">
                <div className="mx-auto w-full max-w-xl lg:col-span-7 lg:max-w-none">
                    {/* Step strip (phones) */}
                    <div className="flex h-14 items-center gap-3 lg:hidden">
                        <Skeleton className="h-10 w-10 rounded-xl" />
                        <div className="flex-1">
                            <Skeleton className="h-3.5 w-28 rounded" />
                            <Skeleton className="mt-1.5 h-3 w-40 rounded" />
                        </div>
                        <Skeleton className="h-8 w-20 rounded-full" />
                    </div>
                    <div className="mb-4 grid grid-cols-3 gap-1.5 lg:hidden">
                        <Skeleton className="h-[3px] rounded-full" />
                        <Skeleton className="h-[3px] rounded-full" />
                        <Skeleton className="h-[3px] rounded-full" />
                    </div>

                    <div className="lg:rounded-card lg:border lg:border-line lg:bg-surface lg:p-8 lg:shadow-soft">
                        {/* Progress ribbon (lg) */}
                        <div className="mb-6 hidden grid-cols-3 gap-2 lg:grid">
                            <Skeleton className="h-[3px] rounded-full" />
                            <Skeleton className="h-[3px] rounded-full" />
                            <Skeleton className="h-[3px] rounded-full" />
                        </div>
                        <Skeleton className="hidden h-3 w-20 rounded lg:block" />
                        {/* Step title */}
                        <Skeleton className="mt-2 h-8 w-44 rounded-lg" />
                        <Skeleton className="mt-2.5 h-4 w-60 rounded-md" />

                        {/* Their name */}
                        <Skeleton className="mt-7 h-3 w-24 rounded lg:mt-9" />
                        <Skeleton className="mt-2.5 h-[52px] w-full rounded-xl" />

                        {/* Relationship chips */}
                        <Skeleton className="mt-7 h-3 w-44 rounded lg:mt-9" />
                        <div className="mt-3 flex flex-col gap-2">
                            {CHIP_ROWS.map((row, r) => (
                                <div key={r} className={`flex gap-2 ${row.className || ''}`}>
                                    {row.chips.map((w, i) => <Skeleton key={i} className={`h-11 ${w} rounded-full`} />)}
                                </div>
                            ))}
                        </div>

                        {/* Birthday + age */}
                        <div className="mt-8 grid grid-cols-[1.6fr_1fr] gap-3">
                            <div>
                                <Skeleton className="h-3 w-28 rounded" />
                                <Skeleton className="mt-2.5 h-[52px] w-full rounded-xl" />
                            </div>
                            <div>
                                <Skeleton className="h-3 w-14 rounded" />
                                <Skeleton className="mt-2.5 h-[52px] w-full rounded-xl" />
                            </div>
                        </div>
                        <Skeleton className="mt-4 h-3 w-48 rounded" />
                        <div className="mt-3 flex gap-2">
                            {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-11 w-11 rounded-full" />)}
                        </div>

                        {/* Sender */}
                        <Skeleton className="mt-8 h-3 w-32 rounded" />
                        <Skeleton className="mt-2.5 h-[52px] w-full rounded-xl" />

                        {/* CTA */}
                        <Skeleton className="mb-[22px] mt-10 h-14 w-full rounded-full lg:mb-[3px] lg:mt-14" />
                    </div>
                </div>

                {/* Phone preview column (lg) */}
                <div className="hidden lg:col-span-5 lg:flex lg:flex-col lg:items-center">
                    <Skeleton className="h-10 w-[260px] rounded-full" />
                    <Skeleton className="mt-5 h-[560px] w-[280px] rounded-[44px]" />
                </div>
            </div>
        </div>
    );
}

export { GeneratorSkeleton };
