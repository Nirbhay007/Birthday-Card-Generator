/**
 * The reaction flow as a small state machine (pure, no imports).
 *
 *   idle       the ask is showing (or nothing yet)
 *   consent    the consent sheet is open
 *   starting   waiting for the camera permission
 *   armed      camera on, mirrored bubble up, "recording starts when you tap the gift"
 *   recording  the 15 s ring is running
 *   ready      the clip is made; "Your reaction is ready · Watch it"
 *   review     the recipient is watching it; Send or Delete
 *   sending    uploading (progress 0-1)
 *   sent       "Sent to {sender}. Only they can see it."
 *   done       nothing more to show, except `note` while it has one:
 *              declined | denied | unavailable | camera_off | camera_lost |
 *              too_short | discarded | deleted
 *
 * Nothing leaves the phone before `send_start`. The camera is only on in
 * starting, armed and recording.
 */

export const CAMERA_PHASES = ['starting', 'armed', 'recording'];

/** First state of a visit: what this device remembers (a sent clip, a "no thanks"). */
export function initialReactionState({ sent = null, declined = false } = {}) {
    if (sent) return { phase: 'sent', note: null, error: '', progress: 0, elapsedMs: 0, durationMs: 0, sent };
    return { phase: declined ? 'done' : 'idle', note: declined ? 'declined' : null, error: '', progress: 0, elapsedMs: 0, durationMs: 0, sent: null };
}

const finished = (state, note) => ({ ...state, phase: 'done', note, error: '', progress: 0, elapsedMs: 0 });

export function reactionReducer(state, action) {
    switch (action.type) {
        case 'accept':
            return state.phase === 'idle' || (state.phase === 'done' && (state.note === 'denied' || state.note === 'unavailable' || state.note === 'camera_lost'))
                ? { ...state, phase: 'consent', note: null }
                : state;
        case 'consent_closed':
            return state.phase === 'consent' ? { ...state, phase: 'idle' } : state;
        case 'decline':
            return state.phase === 'idle' || state.phase === 'consent' ? finished(state, 'declined') : state;
        case 'starting':
            return state.phase === 'consent' ? { ...state, phase: 'starting' } : state;
        case 'denied':
            return state.phase === 'starting' || state.phase === 'armed' ? finished(state, action.unavailable ? 'unavailable' : 'denied') : state;
        case 'armed':
            return state.phase === 'starting' ? { ...state, phase: 'armed' } : state;
        case 'camera_off':
            return state.phase === 'armed' ? finished(state, 'camera_off') : state;
        case 'camera_lost':
            return state.phase === 'armed' || state.phase === 'starting' ? finished(state, 'camera_lost') : state;
        case 'recording':
            return state.phase === 'armed' ? { ...state, phase: 'recording', elapsedMs: 0 } : state;
        case 'tick':
            return state.phase === 'recording' ? { ...state, elapsedMs: action.elapsedMs } : state;
        case 'stopped':
            return state.phase === 'recording' ? { ...state, phase: 'ready', durationMs: action.durationMs, elapsedMs: 0 } : state;
        case 'too_short':
            return state.phase === 'recording' ? finished(state, 'too_short') : state;
        case 'review_open':
            return state.phase === 'ready' ? { ...state, phase: 'review', error: '' } : state;
        case 'review_close':
            return state.phase === 'review' ? { ...state, phase: 'ready' } : state;
        case 'send_start':
            return state.phase === 'review' ? { ...state, phase: 'sending', progress: 0, error: '' } : state;
        case 'progress':
            return state.phase === 'sending' ? { ...state, progress: action.progress } : state;
        case 'send_failed':
            return state.phase === 'sending' ? { ...state, phase: 'review', progress: 0, error: action.error || '' } : state;
        case 'sent':
            return state.phase === 'sending' ? { ...state, phase: 'sent', sent: action.record, progress: 1, error: '' } : state;
        case 'discard':
            return state.phase === 'ready' || state.phase === 'review' ? finished(state, 'discarded') : state;
        case 'delete_failed':
            return state.phase === 'sent' ? { ...state, error: action.error || '' } : state;
        case 'deleted':
            return state.phase === 'sent' ? { ...finished(state, 'deleted'), sent: null } : state;
        case 'dismiss_note':
            return state.phase === 'done' ? { ...state, note: null } : state;
        default:
            return state;
    }
}
