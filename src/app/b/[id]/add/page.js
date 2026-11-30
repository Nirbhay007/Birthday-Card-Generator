import prisma from '@/lib/prisma';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { buildClientPage } from '@/lib/entitlements';
import GroupWishForm from '@/components/GroupWishForm';
import GroupWishes from '@/components/GroupWishes';

/**
 * Public contributor page for a group card.
 *
 * Only exists for group cards. It is intentionally noindex: it is a private
 * share link, not a landing page. The card itself stays the canonical,
 * recipient-facing page. It wears the card's own look: [data-theme] is the
 * card's ACTIVE theme, resolved by buildClientPage (the same gate as /b/[id]).
 */
export const revalidate = 60;

const PAGE_SELECT = {
    id: true,
    recipientName: true,
    senderName: true,
    isGroup: true,
    isVip: true,
    isVipPro: true,
    plan: true,
    theme: true,
};

async function loadGroupCard(id) {
    const page = await prisma.birthdayPage.findUnique({ where: { id }, select: PAGE_SELECT });
    if (!page) return null;
    const { clientPage } = buildClientPage(page);
    if (!clientPage.isGroup) return null;
    return clientPage;
}

export async function generateMetadata({ params }) {
    const { id } = await params;
    const card = await loadGroupCard(id);

    if (!card) {
        return { title: 'Group card not found', robots: { index: false, follow: false } };
    }

    return {
        title: `Sign ${card.recipientName}’s birthday card`,
        description: `Everyone is adding a birthday wish for ${card.recipientName}. Add yours in one tap.`,
        robots: { index: false, follow: false },
        alternates: { canonical: `/b/${id}/add` },
    };
}

export default async function GroupWishPage({ params }) {
    const { id } = await params;
    const card = await loadGroupCard(id);

    if (!card) notFound();

    return (
        <main
            data-theme={card.theme}
            className="relative isolate min-h-[100dvh] overflow-hidden px-4 pb-16 pt-4 sm:pt-8"
            style={{
                backgroundColor: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-body)',
            }}
        >
            {/* Static glow in the card's accent colour (card-theme asset, no animation). */}
            <span
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-[-18rem] -z-10 h-[36rem] w-[52rem] max-w-[200vw] -translate-x-1/2 rounded-full opacity-[0.14]"
                style={{ background: 'radial-gradient(closest-side, var(--accent-color), transparent)' }}
            />

            <div className="mx-auto max-w-xl">
                <nav aria-label="Back to the card">
                    <Link
                        href={`/b/${card.id}`}
                        className="press -ml-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2 text-sm font-semibold opacity-80 hover:opacity-100"
                    >
                        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
                        Back to {card.recipientName}&apos;s card
                    </Link>
                </nav>

                <div className="mt-8 sm:mt-10">
                    <GroupWishForm pageId={card.id} recipientName={card.recipientName} />
                </div>
            </div>

            <div className="mx-auto mt-14 max-w-3xl">
                <GroupWishes pageId={card.id} recipientName={card.recipientName} hideCta headingLevel={2} />
            </div>

            <p className="mt-4 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                Made with{' '}
                <Link href="/" className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4">
                    BirthdayGen
                </Link>
            </p>
        </main>
    );
}
