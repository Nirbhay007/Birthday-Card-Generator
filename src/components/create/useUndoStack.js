'use client';

import { useCallback, useMemo, useState } from 'react';

/**
 * useUndoStack(limit = 5) → { push(value), pop(), clear(), peek, canUndo, size }
 *
 * A tiny bounded history for the message tone chips: push the text before a
 * tone change, pop it back on Undo. Only the newest `limit` entries are kept.
 */
export default function useUndoStack(limit = 5) {
    const [stack, setStack] = useState([]);
    const max = Math.max(1, Number(limit) || 5);

    const push = useCallback((value) => {
        setStack((prev) => [...prev, value].slice(-max));
    }, [max]);

    // Returns the value that was on top (undefined when empty) and drops it.
    const pop = useCallback(() => {
        if (!stack.length) return undefined;
        const top = stack[stack.length - 1];
        setStack((prev) => prev.slice(0, -1));
        return top;
    }, [stack]);

    const clear = useCallback(() => setStack([]), []);

    const peek = stack.length ? stack[stack.length - 1] : undefined;

    return useMemo(
        () => ({ push, pop, clear, peek, canUndo: stack.length > 0, size: stack.length }),
        [push, pop, clear, peek, stack.length],
    );
}

export { useUndoStack };
