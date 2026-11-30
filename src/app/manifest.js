export default function manifest() {
  return {
    name: 'BirthdayGen - Personalized Birthday Card Generator',
    short_name: 'BirthdayGen',
    description: 'Create interactive personalized birthday pages with candles, music, photos, and heartfelt messages.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FAF9F7',
    theme_color: '#FAF9F7',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
