import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Breadcrumbs({ items: [{ name, url }], tone = 'paper'|'velvet', className })
 *
 * Server component. Takes the SAME `items` array the page passes to
 * getBreadcrumbSchema(), so the visible trail always matches the
 * BreadcrumbList JSON-LD. The last item is the current page (aria-current,
 * not a link). Links are 44px tall for touch without looking chunky.
 */
export default function Breadcrumbs({ items = [], tone = 'paper', className }) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const velvet = tone === 'velvet';
    const last = items.length - 1;

    return (
        <nav aria-label="Breadcrumb" className={cn('min-w-0', className)}>
            <ol className="flex min-w-0 flex-wrap items-center gap-x-1 text-sm leading-none">
                {items.map((item, i) => (
                    <li key={`${item.url}-${i}`} className={cn('flex min-w-0 items-center gap-x-1', i === last && 'min-w-0 flex-1')}>
                        {i === last ? (
                            <span
                                aria-current="page"
                                className={cn('inline-flex min-h-[44px] min-w-0 items-center truncate font-medium', velvet ? 'text-velvet-ink' : 'text-ink')}
                            >
                                <span className="truncate">{item.name}</span>
                            </span>
                        ) : (
                            <>
                                <Link
                                    href={item.url}
                                    className={cn(
                                        'inline-flex min-h-[44px] items-center whitespace-nowrap underline-offset-4 transition-colors duration-160 ease-std hover:underline',
                                        velvet ? 'text-velvet-muted hover:text-velvet-ink' : 'text-muted hover:text-ink',
                                    )}
                                >
                                    {item.name}
                                </Link>
                                <ChevronRight
                                    size={14}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                    className={cn('shrink-0', velvet ? 'text-velvet-muted/70' : 'text-subtle/70')}
                                />
                            </>
                        )}
                    </li>
                ))}
            </ol>
        </nav>
    );
}

export { Breadcrumbs };
