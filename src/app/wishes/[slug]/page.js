import { renderWishHub, wishHubMetadata, wishStaticParams } from '@/components/hubs/hubRoutes';

export const revalidate = 86400;
export const dynamicParams = false;

export const generateStaticParams = () => wishStaticParams('en');

export const generateMetadata = ({ params }) => wishHubMetadata('en', params);

export default async function WishHubRoute({ params }) {
    return renderWishHub('en', params);
}
