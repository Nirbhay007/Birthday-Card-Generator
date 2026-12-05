/**
 * Music track catalogue and the preview player. The Web Audio synthesizer
 * (fallback for tracks without an MP3) lives in lib/synth.js and is loaded
 * on demand.
 *
 * Free tier:
 * - 'classic': Bundled local MP3 (/happy-birthday.mp3)
 * - 'off': Silent
 * 
 * VIP tier (paid upgrade; prices live in src/lib/pricing.js):
 * - 'rock': Rock & Roll Birthday (High-voltage electric guitars, punchy drums & driving rock energy)
 * - 'party': Electronic Party Pop (Punchy dance beat, bass pulse & bright hooks)
 * - 'retro': Cyber Synthwave 80s (Nostalgic analog detuned synth lead & 80s drum groove)
 * - 'musicbox': Starlight Music Box (Celestial chime bells with sparkling harmonics)
 * - 'strings': Royal Symphony Strings (Lush cinematic strings with rich harmony)
 * - 'piano': Moonlight Jazz Piano (Warm romantic grand piano chords)
 */

export const FREE_TRACKS = [
    { id: 'classic', name: 'Classic Birthday Song', desc: 'The familiar sing-along', emoji: '🎂', vip: false },
    { id: 'off', name: 'No Music', desc: 'Silent surprise', emoji: '🔇', vip: false },
];

export const VIP_TRACKS = [
    { id: 'rock', name: 'Rock & Roll Birthday', desc: 'Punchy live drums, overdrive electric guitars & high-voltage energy', emoji: '🎸', vip: true },
    { id: 'party', name: 'Electronic Party Pop', desc: 'Upbeat bouncy dance drop & festival hooks', emoji: '🎉', vip: true },
    { id: 'piano', name: 'Moonlight Jazz Piano', desc: 'Warm romantic keys, upright bass & brushed swing drums', emoji: '🎹', vip: true },
    { id: 'strings', name: 'Royal Symphony Strings', desc: 'Lush cinematic string orchestra & rich harmony', emoji: '🎻', vip: true },
    { id: 'retro', name: 'Cyber Retro 8-Bit', desc: 'Nostalgic arcade chiptune & retro synth groove', emoji: '👾', vip: true },
    { id: 'musicbox', name: 'Starlight Music Box', desc: 'Dreamy acoustic music box chime bells', emoji: '🎠', vip: true },
    { id: 'acoustic', name: 'Acoustic Guitar Serenade', desc: 'Warm acoustic fingerstyle guitar & gentle melody', emoji: '🪕', vip: true },
    { id: 'reggae', name: 'Island Reggae Birthday', desc: 'Sunny Caribbean reggae groove & upbeat rhythm', emoji: '🌴', vip: true },
];

export const PRO_TRACKS = [
    { id: 'techno', name: 'Neon Afterglow Techno', desc: 'Hypnotic four-on-the-floor pulse & late-night glow', emoji: '🌌', vip: true },
    { id: 'chamber', name: 'Grand Chamber Waltz', desc: 'Sweeping ballroom waltz with velvet ensemble', emoji: '🎻', vip: true },
    { id: 'marching', name: 'Golden Jubilee March', desc: 'Triumphant celebratory brass march', emoji: '🎺', vip: true },
];

export const ALL_TRACKS = [...FREE_TRACKS, ...VIP_TRACKS, ...PRO_TRACKS];

// Backward-compatibility exports for /premium universe
export const TRACKS = ALL_TRACKS;
export const PREMIUM_TRACKS = VIP_TRACKS;

export function getTrackSrc(id, customUrl = null) {
    const target = resolveTrackId(id);
    if (target === 'custom') return customUrl || null;
    if (target === 'classic') return '/happy-birthday.mp3';
    if (target === 'rock') return '/audio/rock.mp3';
    if (target === 'party') return '/audio/party.mp3';
    if (target === 'piano') return '/audio/piano.mp3';
    if (target === 'strings') return '/audio/strings.mp3';
    if (target === 'retro') return '/audio/retro.mp3';
    if (target === 'musicbox') return '/audio/musicbox.mp3';
    if (target === 'acoustic') return '/audio/acoustic.mp3';
    if (target === 'reggae') return '/audio/reggae.mp3';
    if (target === 'techno') return '/audio/techno.mp3';
    if (target === 'chamber') return '/audio/chamber.mp3';
    if (target === 'marching') return '/audio/marching.mp3';
    return null;
}

// Legacy alias mapping for DB cards
export const TRACK_ALIASES = {
    beats: 'party',
    waltz: 'musicbox',
    lullaby: 'musicbox',
    fanfare: 'strings',
};

export function resolveTrackId(rawId) {
    if (!rawId) return 'classic';
    const clean = String(rawId).trim().toLowerCase();
    return TRACK_ALIASES[clean] || clean;
}

export function getTrackName(id, customName = null) {
    if (id === 'custom') return customName || 'Your Custom Song';
    const target = resolveTrackId(id);
    const found = ALL_TRACKS.find((t) => t.id === target);
    return found ? found.name : 'Classic Birthday Song';
}

export function isVipTrack(id) {
    const target = resolveTrackId(id);
    return VIP_TRACKS.some((t) => t.id === target);
}

/**
 * Module-level tracker for active preview playback.
 * Enforces strictly ONE sound playing at any time across the application.
 */
let currentPreview = null;

export function stopAllAudioPreviews() {
    if (currentPreview) {
        try {
            currentPreview.stop();
        } catch { }
        currentPreview = null;
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bgen:preview_stopped'));
    }
}

/**
 * Universal preview player for CreateForm & VipCustomizerModal.
 * Instantly stops any previously playing preview, isolates playback,
 * and notifies listeners.
 *
 * playAudioPreview(trackId, onEnded, { maxMs, fadeMs } = {})
 * - maxMs (optional): stop the preview after this many milliseconds. The
 *   create flow uses 10s snippets so a tap never commits to a whole song.
 * - fadeMs (optional): fade the volume out over the last fadeMs before maxMs
 *   (MP3 path; iOS Safari ignores element volume, so there it simply stops).
 * onEnded fires when playback finishes on its own (natural end or maxMs),
 * never when the caller stops it through controller.stop().
 */
export function playAudioPreview(trackId, onEnded, opts = {}) {
    // 1. Immediately terminate any existing preview
    stopAllAudioPreviews();

    const target = resolveTrackId(trackId);
    const maxMs = Number(opts?.maxMs) > 0 ? Number(opts.maxMs) : 0;
    const fadeMs = maxMs ? Math.min(Math.max(0, Number(opts?.fadeMs) || 0), maxMs) : 0;

    if (target === 'off') {
        if (onEnded) onEnded();
        return { stop: () => { } };
    }

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bgen:preview_started', { detail: { trackId: target } }));
    }

    // High-fidelity MP3 playback for all tracks with audio files
    const audioSrc = getTrackSrc(target);
    if (audioSrc) {
        try {
            const audio = new Audio(audioSrc);
            let ended = false;
            let fadeTimer = null;
            let stopTimer = null;
            let fadeRaf = 0;

            const clearTimers = () => {
                if (fadeTimer) clearTimeout(fadeTimer);
                if (stopTimer) clearTimeout(stopTimer);
                if (fadeRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(fadeRaf);
                fadeTimer = null;
                stopTimer = null;
                fadeRaf = 0;
            };
            const halt = () => {
                clearTimers();
                try {
                    audio.onended = null;
                    audio.onerror = null;
                    audio.pause();
                    audio.currentTime = 0;
                    audio.src = '';
                } catch { }
            };
            const finish = () => {
                if (ended) return;
                ended = true;
                halt();
                if (currentPreview?.id === target && currentPreview?.audio === audio) currentPreview = null;
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('bgen:preview_stopped'));
                }
                if (onEnded) onEnded();
            };

            audio.currentTime = 0;
            // A file that fails to load or a blocked play() ends the preview
            // at once, so no "Previewing…" UI is left running over silence.
            // (A stop() before play() resolves rejects with AbortError after
            // `ended` is already set, so finish() is then a no-op.)
            audio.onerror = finish;
            audio.play().catch(() => finish());
            audio.onended = finish;

            if (maxMs) {
                if (fadeMs > 0) {
                    fadeTimer = setTimeout(() => {
                        const startedAt = performance.now();
                        const from = audio.volume;
                        const step = () => {
                            if (ended) return;
                            const t = Math.min(1, (performance.now() - startedAt) / fadeMs);
                            try { audio.volume = Math.max(0, from * (1 - t)); } catch { }
                            if (t < 1) fadeRaf = requestAnimationFrame(step);
                        };
                        fadeRaf = requestAnimationFrame(step);
                    }, Math.max(0, maxMs - fadeMs));
                }
                stopTimer = setTimeout(finish, maxMs);
            }

            const controller = {
                id: target,
                audio,
                stop: () => {
                    ended = true;
                    halt();
                },
            };
            currentPreview = controller;
            return controller;
        } catch {
            if (onEnded) onEnded();
            return { stop: () => { } };
        }
    }

    // No file for this track (a legacy id, or a custom song without a URL):
    // synthesise it. The synth loads on demand (lib/synth.js); the controller
    // is returned at once, and a stop() before the module arrives wins.
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) {
            if (onEnded) onEnded();
            return { stop: () => { } };
        }
        // Created and resumed here, inside the tap (iOS only unlocks audio there).
        const ctx = new Ctx();
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => { });
        }

        let cancelSchedule = null;
        let isStopped = false;
        let stopTimer = null;

        const cleanup = () => {
            if (isStopped) return;
            isStopped = true;
            if (stopTimer) clearTimeout(stopTimer);
            if (cancelSchedule) cancelSchedule();
            try {
                ctx.close().catch(() => { });
            } catch { }
            if (currentPreview?.id === target) currentPreview = null;
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('bgen:preview_stopped'));
            }
            if (onEnded) onEnded();
        };

        if (maxMs) stopTimer = setTimeout(cleanup, maxMs);
        import('./synth')
            .then(({ schedulePolyphonicMelody }) => {
                if (isStopped) return;
                cancelSchedule = schedulePolyphonicMelody(ctx, target, () => {
                    cleanup();
                });
            })
            .catch(() => cleanup());

        const controller = {
            id: target,
            stop: () => {
                cleanup();
            },
        };
        currentPreview = controller;
        return controller;
    } catch {
        if (onEnded) onEnded();
        return { stop: () => { } };
    }
}

export const BIRTHDAY_OPENED_EVENT = 'birthday:opened';
