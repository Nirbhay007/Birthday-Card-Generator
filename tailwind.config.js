const plugin = require('tailwindcss/plugin');

/** @type {import('tailwindcss').Config} */
module.exports = {
    content: [
        "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
        "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
        "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
        "./src/hooks/**/*.{js,ts,jsx,tsx,mdx}",
    ],
    theme: {
        extend: {
            colors: {
                // "Candlelight on Paper" (see DESIGN.md). Free lives in daylight
                // (paper, ink, one vermilion accent); paid lives in a candlelit
                // velvet room with champagne gold for paid meaning only.
                ink: {
                    DEFAULT: '#1C1917',
                    2: '#292524',
                },
                paper: {
                    DEFAULT: '#FAF9F7',
                    2: '#F3EFE9',
                },
                muted: '#57534E',
                subtle: '#78716C',
                surface: '#FFFFFF',
                line: {
                    DEFAULT: 'rgba(28,25,23,0.08)',
                    strong: 'rgba(28,25,23,0.14)',
                },
                // Illustration only: candle cores and the glow behind flames.
                flame: {
                    DEFAULT: '#FFB23E',
                    glow: 'rgba(255,178,62,0.35)',
                },
                velvet: {
                    DEFAULT: '#120E0C',
                    2: '#1B1512',
                    3: '#261D18',
                    line: 'rgba(255,236,214,0.09)',
                    ink: '#F6EFE6',
                    muted: '#B5A99C',
                },
                brand: {
                    50: '#FCF4F0',
                    100: '#F9E6DE',
                    200: '#F4CBBB',
                    300: '#ECA98D',
                    400: '#E17C55',
                    500: '#D6542B',
                    600: '#C5401A',
                    700: '#A33514',
                    800: '#852C12',
                    900: '#6E2613',
                    950: '#3B1309',
                },
                // Paid meaning only (badges, emphasis ring, crown, keepsake,
                // unlock celebration, locked photos). Never decorative.
                gold: {
                    DEFAULT: '#F2C14E',
                    soft: '#FBF3DC',
                    200: '#FBE7B0',
                    300: '#F7DC9A',
                    400: '#F2C14E',
                    600: '#C8962B',
                    800: '#6B4A0F',
                },
                success: '#2F855A',
                danger: '#B42318',
                // WhatsApp share / reply buttons only, always with ink text.
                whatsapp: '#25D366',
                // Legacy components were built on Tailwind's purple-* utilities.
                // Remapping the scale to the brand vermilion keeps every
                // pre-revamp surface on-palette without touching class strings
                // (see DESIGN.md).
                purple: {
                    50: '#FCF4F0',
                    100: '#F9E6DE',
                    200: '#F4CBBB',
                    300: '#ECA98D',
                    400: '#E17C55',
                    500: '#D6542B',
                    600: '#C5401A',
                    700: '#A33514',
                    800: '#852C12',
                    900: '#6E2613',
                    950: '#3B1309',
                },
            },
            fontFamily: {
                sans: ['var(--font-geist)', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
                display: ['var(--font-bricolage)', 'var(--font-geist)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
            },
            fontSize: {
                'display-xl': ['clamp(2.5rem, 1.5rem + 4.5vw, 4.75rem)', { lineHeight: '.98', letterSpacing: '-0.035em', fontWeight: '800' }],
                'display-l': ['clamp(2rem, 1.4rem + 2.6vw, 3.25rem)', { lineHeight: '1.02', letterSpacing: '-0.03em', fontWeight: '800' }],
                'display-m': ['clamp(1.375rem, 1.15rem + 1vw, 1.875rem)', { lineHeight: '1.1', letterSpacing: '-0.02em', fontWeight: '700' }],
                price: ['clamp(2.5rem, 1.75rem + 3vw, 4rem)', { lineHeight: '1', fontWeight: '800' }],
                'body-l': ['1.125rem', { lineHeight: '1.6' }],
                micro: ['.75rem', { lineHeight: '1.4' }],
                eyebrow: ['.75rem', { lineHeight: '1.4', letterSpacing: '.16em', fontWeight: '600' }],
            },
            transitionTimingFunction: {
                expo: 'cubic-bezier(0.16, 1, 0.3, 1)',
                'expo-in': 'cubic-bezier(0.5, 0, 0.75, 0)',
                morph: 'cubic-bezier(0.65, 0, 0.35, 1)',
                loop: 'cubic-bezier(0.37, 0, 0.63, 1)',
                std: 'cubic-bezier(0.2, 0, 0, 1)',
            },
            transitionDuration: {
                90: '90ms',
                160: '160ms',
                240: '240ms',
                320: '320ms',
                380: '380ms',
                560: '560ms',
            },
            borderRadius: {
                card: '1.5rem',
                sheet: '2rem',
            },
            boxShadow: {
                soft: '0 1px 2px rgba(28, 25, 23, 0.04), 0 12px 32px -12px rgba(28, 25, 23, 0.12)',
                lift: '0 2px 4px rgba(28, 25, 23, 0.04), 0 24px 48px -16px rgba(28, 25, 23, 0.18)',
                sheet: '0 -8px 40px -12px rgba(28,25,23,.28)',
                'glow-flame': '0 12px 28px -12px rgba(197,64,26,.55)',
                'glow-gold': '0 0 0 1px rgba(242,193,78,.6), 0 20px 48px -20px rgba(242,193,78,.5)',
            },
            keyframes: {
                flame: {
                    '0%, 100%': { transform: 'scale(1) rotate(-2deg)', opacity: '1' },
                    '33%': { transform: 'scale(1.06, 1.12) rotate(2deg)', opacity: '0.95' },
                    '66%': { transform: 'scale(0.96, 1.04) rotate(-1deg)', opacity: '0.93' },
                },
                // Same curve as themes.css so the two definitions never disagree.
                'gift-wiggle': {
                    '0%, 100%': { transform: 'rotate(-2.5deg) scale(1)' },
                    '50%': { transform: 'rotate(2.5deg) scale(1.04)' },
                },
                eq: {
                    '0%, 100%': { transform: 'scaleY(0.3)' },
                    '50%': { transform: 'scaleY(1)' },
                },
                sheen: {
                    '0%': { transform: 'translateX(-100%)' },
                    '100%': { transform: 'translateX(100%)' },
                },
            },
            animation: {
                flame: 'flame 1.6s cubic-bezier(0.37, 0, 0.63, 1) infinite',
                'gift-wiggle': 'gift-wiggle 2.8s cubic-bezier(0.37, 0, 0.63, 1) infinite',
                eq: 'eq 1.1s cubic-bezier(0.37, 0, 0.63, 1) infinite',
                sheen: 'sheen 1.4s cubic-bezier(0.65, 0, 0.35, 1) infinite',
            },
        },
    },
    plugins: [
        // Input-modality variants: `fine:` = a real mouse/trackpad, `touch:` =
        // no hover. Registered as variants (not theme.screens raw entries)
        // because any raw/object screen makes Tailwind 3.4 disable every
        // min-*/max-* variant (including max-[767px]:) project-wide.
        plugin(({ addVariant }) => {
            addVariant('fine', '@media (hover: hover) and (pointer: fine)');
            addVariant('touch', '@media (hover: none)');
        }),
    ],
};
