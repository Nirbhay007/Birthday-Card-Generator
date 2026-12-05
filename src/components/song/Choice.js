'use client';

import { useRef } from 'react';

/**
 * ChoiceGroup({ label, labelledBy, options, value, onChange, columns, variant, className })
 *
 * A radiogroup of big tappable choices: role="radiogroup" with button
 * role="radio" children, roving tabindex, arrow keys move AND select (the
 * native radio feel). options: [{ id, label, desc?, disabled?, extra? }].
 * `extra` is rendered next to (not inside) the radio, for a control that must
 * not be nested in it (a sample play button). Every target is at least 48 px.
 *   variant 'chip'  a wrapped row of pills
 *   variant 'card'  a stack or grid of cards with a label and a description
 */
export default function ChoiceGroup({ label, labelledBy, options, value, onChange, columns = 1, variant = 'chip', className = '' }) {
    const refs = useRef({});
    const enabled = options.filter((o) => !o.disabled);

    const onKeyDown = (event, id) => {
        const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        const step = keys[event.key];
        if (!step) return;
        event.preventDefault();
        const at = enabled.findIndex((o) => o.id === id);
        const next = enabled[(at + step + enabled.length) % enabled.length];
        if (!next) return;
        onChange(next.id);
        refs.current[next.id]?.focus();
    };

    const firstEnabled = enabled[0]?.id;
    const tabbable = options.some((o) => o.id === value && !o.disabled) ? value : firstEnabled;

    return (
        <div
            role="radiogroup"
            aria-label={labelledBy ? undefined : label}
            aria-labelledby={labelledBy || undefined}
            className={`sg-choice sg-choice-${variant} ${className}`.trim()}
            style={variant === 'card' && columns > 1 ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
        >
            {options.map((o) => {
                const checked = o.id === value;
                return (
                    <div key={o.id} className="sg-choice-item" data-extra={o.extra ? 'true' : undefined}>
                        <button
                            ref={(el) => { refs.current[o.id] = el; }}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            aria-disabled={o.disabled || undefined}
                            disabled={o.disabled}
                            tabIndex={o.id === tabbable ? 0 : -1}
                            onClick={() => { if (!o.disabled) onChange(o.id); }}
                            onKeyDown={(event) => onKeyDown(event, o.id)}
                            className="sg-choice-btn"
                            data-checked={checked ? 'true' : 'false'}
                        >
                            <span className="sg-choice-label">{o.label}</span>
                            {o.desc ? <span className="sg-choice-desc">{o.desc}</span> : null}
                        </button>
                        {o.extra || null}
                    </div>
                );
            })}
        </div>
    );
}

export { ChoiceGroup };
