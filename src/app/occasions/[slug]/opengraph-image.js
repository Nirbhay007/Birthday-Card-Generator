import { listOccasionEntries } from '@/content/occasions/index';
import { occasionOgSpec, renderHubOg } from '@/lib/hubOg';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const dynamicParams = false;

export const generateStaticParams = () => listOccasionEntries('en').filter((e) => e.slug !== 'anniversary').map((e) => ({ slug: e.slug }));

export default async function Image({ params }) {
    const { slug } = await params;
    return renderHubOg(occasionOgSpec('en', slug));
}
