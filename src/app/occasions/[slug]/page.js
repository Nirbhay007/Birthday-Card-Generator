import { occasionHubMetadata, occasionStaticParams, renderOccasionHub } from '@/components/hubs/hubRoutes';

export const revalidate = 86400;
export const dynamicParams = false;

export const generateStaticParams = () => occasionStaticParams('en');

export const generateMetadata = ({ params }) => occasionHubMetadata('en', params);

export default async function OccasionHubRoute({ params }) {
    return renderOccasionHub('en', params);
}
