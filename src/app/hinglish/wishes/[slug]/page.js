import { renderWishHub, wishHubMetadata, wishStaticParams } from '@/components/hubs/hubRoutes';

export const revalidate = 86400;
export const dynamicParams = false;

export const generateStaticParams = () => wishStaticParams('hinglish');

export const generateMetadata = ({ params }) => wishHubMetadata('hinglish', params);

export default async function WishHubRoute({ params }) {
    return renderWishHub('hinglish', params);
}
