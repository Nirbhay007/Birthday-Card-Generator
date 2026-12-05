import { occasionHubMetadata, occasionStaticParams, renderOccasionHub } from '@/components/hubs/hubRoutes';

export const revalidate = 86400;
export const dynamicParams = false;

export const generateStaticParams = () => occasionStaticParams('hinglish');

export const generateMetadata = ({ params }) => occasionHubMetadata('hinglish', params);

export default async function OccasionHubRoute({ params }) {
    return renderOccasionHub('hinglish', params);
}
