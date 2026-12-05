import { occasionOgSpec, renderHubOg } from '@/lib/hubOg';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
    return renderHubOg(occasionOgSpec('en', 'anniversary'));
}
