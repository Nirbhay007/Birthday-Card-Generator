import { landingMetadata, renderLanding } from '@/components/hubs/hubRoutes';

export const revalidate = 86400;

export const generateMetadata = () => landingMetadata('hinglish');

export default function LandingRoute() {
    return renderLanding('hinglish');
}
