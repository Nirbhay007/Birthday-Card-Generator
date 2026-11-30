import Link from 'next/link';

// One robots directive for every 404 (the root layout's index/follow would
// otherwise be emitted next to Next's own noindex).
export const metadata = {
    title: 'Page not found',
    robots: { index: false, follow: true },
};

/**
 * 404 for every unknown route and every notFound() (an unknown card id
 * included). Server-rendered, no client JS of its own.
 */
export default function NotFound() {
    return (
        <main className="flex min-h-[100svh] items-center justify-center bg-paper px-5 py-16 text-ink">
            <div className="w-full max-w-md text-center">
                <p className="text-sm font-semibold uppercase tracking-[0.14em] text-brand-600">404 · Not found</p>
                <h1 className="mt-3 font-display text-[2rem] font-semibold leading-tight text-balance">
                    This page could not be found
                </h1>
                <p className="mx-auto mt-3 max-w-sm text-[15px] leading-relaxed text-muted text-pretty">
                    The link may have been cut off when it was copied. If someone sent you a birthday card, ask them to send the link again.
                </p>
                <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                    <Link
                        href="/#create"
                        className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-brand-600 px-6 text-[15px] font-semibold text-white hover:bg-brand-700"
                    >
                        Make a free card
                    </Link>
                    <Link
                        href="/"
                        className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-line-strong px-6 text-[15px] font-semibold text-ink hover:bg-ink/5"
                    >
                        Go to the homepage
                    </Link>
                </div>
            </div>
        </main>
    );
}
