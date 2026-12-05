import { serializeJsonLd } from '@/lib/seo';

/** JsonLd({ schemas }): one <script type="application/ld+json"> per schema object (escaped by serializeJsonLd). */
export default function JsonLd({ schemas = [] }) {
    return schemas.map((schema, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
    ));
}
