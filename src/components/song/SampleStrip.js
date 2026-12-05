'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import './song-player.css';

/**
 * SampleStrip({ items })
 *
 * The "hear a style" tiles on /songs. items come from lib/songs/samples.js
 * joined with the genre names: [{ id, genre, name, desc, src }]. One clip plays
 * at a time (starting one stops the other); a tile is a real <button> with a
 * pressed state, 56px tall. Samples show a STYLE only and the section says so.
 * Rendered only when at least one sample exists.
 */
export default function SampleStrip({ items }) {
    const audioRef = useRef(null);
    const [playing, setPlaying] = useState('');

    useEffect(() => {
        const holder = audioRef;
        return () => holder.current?.pause();
    }, []);

    const toggle = (item) => {
        if (playing === item.id) {
            audioRef.current?.pause();
            setPlaying('');
            return;
        }
        if (!audioRef.current) {
            const audio = new Audio();
            audio.addEventListener('ended', () => setPlaying(''));
            audioRef.current = audio;
        }
        const audio = audioRef.current;
        audio.src = item.src;
        audio.currentTime = 0;
        audio.play().then(() => setPlaying(item.id), () => setPlaying(''));
    };

    return (
        <ul className="sg-samples sg-root">
            {items.map((item) => (
                <li key={item.id}>
                    <button
                        type="button"
                        className="sg-sample-tile"
                        aria-pressed={playing === item.id}
                        onClick={() => toggle(item)}
                        data-song-sample={item.genre}
                    >
                        <span className="sg-sample-icon" aria-hidden="true">
                            {playing === item.id ? <Pause size={18} strokeWidth={0} className="sg-fill" /> : <Play size={18} strokeWidth={0} className="sg-fill" />}
                        </span>
                        <span className="sg-sample-text">
                            <strong>{item.name}</strong>
                            <small>{item.desc}</small>
                        </span>
                    </button>
                </li>
            ))}
        </ul>
    );
}

export { SampleStrip };
