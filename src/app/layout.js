import { Inter, Playfair_Display, Lato, Fredoka, Quicksand, Press_Start_2P, VT323, Bricolage_Grotesque, Geist, Cinzel, Rozha_One, Baloo_2, Bangers, Exo_2, Caveat, Kalam } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import "./themes.css";
import { getWebSiteSchema, getOrganizationSchema, getWebApplicationSchema, serializeJsonLd } from "@/lib/seo";

import HydrationMarker from "@/components/HydrationMarker";
import AttributionCapture from "@/components/AttributionCapture";
import ToasterLazy from "@/components/ui/ToasterLazy";

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

// Marketing type stack (see DESIGN.md): Bricolage Grotesque for display,
// Geist for body/UI — the only two fonts preloaded. The rest are card-theme
// assets used via themes.css: they keep their CSS variables on <html> but load
// lazily (preload: false) so marketing pages never pay for them up front.
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap", preload: false });
const playfair = Playfair_Display({ subsets: ["latin"], variable: "--font-playfair", display: "swap", preload: false });
const lato = Lato({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-lato", display: "swap", preload: false });
const fredoka = Fredoka({ subsets: ["latin"], variable: "--font-fredoka", display: "swap", preload: false });
const quicksand = Quicksand({ subsets: ["latin"], variable: "--font-quicksand", display: "swap", preload: false });
const pressStart = Press_Start_2P({ weight: "400", subsets: ["latin"], variable: "--font-press-start", display: "swap", preload: false });
const vt323 = VT323({ weight: "400", subsets: ["latin"], variable: "--font-vt323", display: "swap", preload: false });
// Growth looks (themes.css section 3) and the handwritten letter. Same
// contract: CSS variables only, preload: false, and each @font-face carries a
// unicode-range, so the browser fetches a face only when a card actually
// draws text in it. Baloo 2, Rozha One and Kalam include Devanagari, so Hindi
// names and messages stay in the look's own type; Caveat (Latin handwriting)
// falls through to Kalam for Devanagari glyphs in HandwrittenMessage.
const cinzel = Cinzel({ subsets: ["latin"], variable: "--font-cinzel", display: "swap", preload: false });
const rozha = Rozha_One({ weight: "400", subsets: ["latin", "devanagari"], variable: "--font-rozha", display: "swap", preload: false });
const baloo = Baloo_2({ subsets: ["latin", "devanagari"], variable: "--font-baloo", display: "swap", preload: false });
const bangers = Bangers({ weight: "400", subsets: ["latin"], variable: "--font-bangers", display: "swap", preload: false });
const exo2 = Exo_2({ subsets: ["latin"], variable: "--font-exo2", display: "swap", preload: false });
const caveat = Caveat({ subsets: ["latin"], variable: "--font-caveat", display: "swap", preload: false });
const kalam = Kalam({ weight: ["400", "700"], subsets: ["latin", "devanagari"], variable: "--font-kalam", display: "swap", preload: false });

// Device tier, set before first paint: 'low' on <=4 cores, <=4GB memory or
// Data Saver. Drives html[data-tier="low"] hooks (no backdrop blur, half the
// confetti, no ambience canvas). Static string, so no user data is inlined.
const DEVICE_TIER_SCRIPT = `(function(){try{var n=navigator,c=n.connection||n.mozConnection||n.webkitConnection,low=(n.hardwareConcurrency&&n.hardwareConcurrency<=4)||(n.deviceMemory&&n.deviceMemory<=4)||(c&&c.saveData===true);document.documentElement.dataset.tier=low?'low':'high'}catch(e){}})()`;

export const metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "BirthdayGen | Free Birthday Website Maker",
    template: "%s | BirthdayGen",
  },
  description: "Make a free personalized birthday website in seconds: interactive cards with photos, music, messages and mic-powered candle blowing. No signup, WhatsApp-ready.",
  keywords: [
    "birthday website maker",
    "free birthday website",
    "make a birthday website",
    "birthday website generator",
    "personalized birthday website",
    "birthday card generator",
    "online birthday greeting card",
    "virtual candle blowing card",
    "digital birthday wish maker",
    "interactive birthday card free",
    "birthday photo gallery card",
    "happy birthday",
    "birthday wishes",
    "birthday card maker",
    "birthday card online free",
    "birthday surprise online",
    "birthday wishes for friend",
    "birthday wishes in hindi",
    "birthday captions for instagram",
    "birthday quotes",
    "birthday status whatsapp",
    "personalized birthday surprise",
    "virtual birthday party",
    "cinematic birthday experience",
    "birthday wishes for husband",
    "birthday wishes for wife",
    "birthday wishes for mom",
    "birthday wishes for dad",
    "birthday wishes for best friend",
    "funny birthday wishes",
    "anniversary wishes",
    "birthday card with candles",
    "free birthday card maker online",
  ],
  authors: [{ name: "BirthdayGen Team", url: baseUrl }],
  creator: "BirthdayGen",
  publisher: "BirthdayGen",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
  manifest: "/manifest.webmanifest",
  // No `alternates` here: the root layout's metadata is inherited by every
  // route, so a page without its own canonical (404s, /unsubscribe) would
  // canonicalize to the homepage. The homepage sets its canonical and
  // hreflang in page.js.
  openGraph: {
    title: "BirthdayGen | Free Birthday Website Maker",
    description: "Design a beautiful, personalized birthday website with custom message, music, photos, and virtual candles. Free, no signup.",
    url: baseUrl,
    siteName: "BirthdayGen",
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/api/og?name=Friend&theme=fun",
        width: 1200,
        height: 630,
        alt: "BirthdayGen - Free Birthday Website Maker",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "BirthdayGen | Free Birthday Website Maker",
    description: "Make someone's birthday unforgettable with a personalized birthday website featuring cards, photos, music and candle blowing.",
    creator: "@birthdaygen",
    images: ["/api/og?name=Friend&theme=fun"],
  },
  // Inherited by every page that does not set its own (hubs, /premium), so
  // they keep the large-image-preview directive.
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

export const viewport = {
  themeColor: "#FAF9F7",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }) {
  const websiteSchema = getWebSiteSchema(baseUrl);
  const organizationSchema = getOrganizationSchema(baseUrl);
  const webAppSchema = getWebApplicationSchema(baseUrl);

  return (
    <html
      lang="en"
      // globals.css smooth-scrolls in-page anchors; this tells Next to jump
      // (not glide) to the top on route changes, e.g. create → /b/<id>.
      data-scroll-behavior="smooth"
      className={`${geist.variable} ${bricolage.variable} ${inter.variable} ${playfair.variable} ${lato.variable} ${fredoka.variable} ${quicksand.variable} ${pressStart.variable} ${vt323.variable} ${cinzel.variable} ${rozha.variable} ${baloo.variable} ${bangers.variable} ${exo2.variable} ${caveat.variable} ${kalam.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: DEVICE_TIER_SCRIPT }} />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />

        {/* Application identity */}
        <meta name="application-name" content="BirthdayGen" />
        <meta name="generator" content="BirthdayGen" />
        {/* Structured data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteSchema) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(organizationSchema) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(webAppSchema) }}
        />
      </head>
      <body>
        <HydrationMarker />
        <AttributionCapture />
        {children}

        {process.env.NEXT_PUBLIC_GA_ID && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${process.env.NEXT_PUBLIC_GA_ID}`}
              strategy="afterInteractive"
            />
            {/* Page URLs only, never the query string: /premium links carry
                the unlock key, names and the letter itself, and a card's
                address bar can hold one-shot flags. The referrer is cut to
                its origin for the same reason. */}
            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                var bgenRef = '';
                try { bgenRef = document.referrer ? new URL(document.referrer).origin + '/' : ''; } catch (e) {}
                gtag('config', '${process.env.NEXT_PUBLIC_GA_ID}', {
                  page_location: location.origin + location.pathname,
                  page_referrer: bgenRef,
                  send_page_view: true,
                });
              `}
            </Script>
          </>
        )}

        {/* Cloudflare Web Analytics: production only (the beacon rejects
            localhost and every dev/preview origin with a console error). */}
        {process.env.NODE_ENV === 'production' && (
          <Script
            src="https://static.cloudflareinsights.com/beacon.min.js"
            strategy="afterInteractive"
            data-cf-beacon='{"token": "59ceaa3fbfc34f339c861188d2d6a2a7"}'
          />
        )}

        <ToasterLazy />
      </body>
    </html>
  );
}
