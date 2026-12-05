import { renderHubOg, INDEX_OG_SPECS } from '@/lib/hubOg';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
    return renderHubOg(INDEX_OG_SPECS.occasions);
}
