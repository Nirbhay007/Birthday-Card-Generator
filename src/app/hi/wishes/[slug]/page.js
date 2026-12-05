import { renderWishHub, wishHubMetadata, wishStaticParams } from '@/components/hubs/hubRoutes';

export const revalidate = 86400;
export const dynamicParams = false;

export const generateStaticParams = () => wishStaticParams('hi');

export const generateMetadata = ({ params }) => wishHubMetadata('hi', params);

export default async function WishHubRoute({ params }) {
    return renderWishHub('hi', params);
}
