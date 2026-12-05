import { listWishEntries } from '@/content/wishes/index';
import { renderHubOg, wishOgSpec } from '@/lib/hubOg';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const dynamicParams = false;

export const generateStaticParams = () => listWishEntries('hinglish').map((e) => ({ slug: e.slug }));

export default async function Image({ params }) {
    const { slug } = await params;
    return renderHubOg(wishOgSpec('hinglish', slug));
}
