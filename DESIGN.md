# BirthdayGen Design System: "Candlelight on Paper"

Branch `feature/premium-revamp`. This file is the contract for every surface. Read it before touching styles.

Sources of truth in code (the code wins when it disagrees with this file):
- `tailwind.config.js` and `src/app/globals.css`: tokens and utilities
- `src/lib/motion.js`: motion constants and helpers
- `src/lib/pricing.js`: prices and plan copy
- `src/lib/entitlements.js`: which features each plan includes
- `src/app/themes.css`: the per-card theme engine

---

## 1. The idea

**Daylight to candlelight.**
- **Free lives in daylight:** porcelain paper, ink type and one vermilion accent.
- **Paid lives in a candlelit room:** warm velvet black, with champagne gold used only for paid meaning.
- **Upgrading should feel like dimming the lights and lighting candles,** never like leaving for another site.

Two motifs tie every surface together. Neither is a gradient.
1. **The Ribbon.** A 2px vermilion line. It draws under the hero headline, then becomes the create-flow step progress, then the bow on the "Wrapping your surprise" overlay, then the bow on the final CTA.
2. **The Flame.** A small CSS candle flame. It is used for:
   - the loading spinner (`FlameSpinner`)
   - the "selected / lit" indicator
   - the plan glyph: Free = 1 flame, VIP = 3, Premiere = 5. Group uses the lucide `Users` icon.

## 2. Audience and context

- India-first consumer gift product, with the WhatsApp share loop at its centre.
- More than 70% of users are on mobile: mid-range Android (Redmi / Realme class), slow 4G, often inside WhatsApp's in-app browser.
- Design and test at **360, 375, 390 and 412px** first, then 768 (tablet) and 1280 (desktop).

## 3. Theme lock

| Surface | Theme |
|---|---|
| `/`, `/wishes*`, `/ages*`, `/anniversary`, `/privacy`, `/terms`, `/refund-policy`, `/contact` | **Paper** (porcelain) |
| Velvet rooms (components with their own background, not theme flips) | the homepage Premiere showcase and `#pricing` band; the final CTA; SiteFooter; every upgrade sheet (post-create sheet, VIP explainer, Customize); `/premium` chrome |
| `/b/[id]`, `/b/[id]/add` | The per-card `[data-theme]` engine in `themes.css`. Every piece of chrome on the card (footer, hearts, share, owner dock, group wall) reads the theme variables. |
| `/premium` | The `.prm-*` system re-pointed to velvet tokens. The `data-ptheme` palettes (aurora, rose, ocean, sunset) stay as per-gift looks. |

No mid-page theme flips.

## 4. Color tokens

These live as CSS variables in `globals.css :root` and as colours in `tailwind.config.js`.

| Token (Tailwind) | Value | Use |
|---|---|---|
| `paper` | #FAF9F7 | page background |
| `paper-2` | #F3EFE9 | sunken wells, skeleton blocks |
| `surface` | #FFFFFF | cards on paper |
| `ink` / `ink-2` | #1C1917 / #292524 | text, dark buttons |
| `muted` | #57534E | secondary text |
| `subtle` | #78716C | meta text only, 14px and up |
| `line` / `line-strong` | rgba(28,25,23,.08) / rgba(28,25,23,.14) | hairlines |
| `brand-50 … brand-950` | existing scale; 600 = #C5401A, 700 = #A33514 | **the only action colour on paper**. 600 is the fill; 700 is hover/pressed; 50 tints a selected chip; 200 is a selected border |
| `flame` / `flame-glow` | #FFB23E / rgba(255,178,62,.35) | illustration only: candle cores, glow behind flames |
| `velvet` / `velvet-2` / `velvet-3` | #120E0C / #1B1512 / #261D18 | room base / raised surface / inputs and hover |
| `velvet-line` | rgba(255,236,214,.09) | hairlines on velvet |
| `velvet-ink` / `velvet-muted` | #F6EFE6 / #B5A99C | text on velvet |
| `gold` (DEFAULT = 400) | 200 #FBE7B0 · 300 #F7DC9A · 400 #F2C14E · 600 #C8962B · 800 #6B4A0F · soft #FBF3DC | **Paid meaning only.** See the gold rules below |
| `success` / `danger` | #2F855A / #B42318 | toasts, inline errors |
| `whatsapp` | #25D366 | **WhatsApp share/reply buttons only**, always with ink text |

Gold usage:
- `gold-400` filled with ink text is the purchase CTA on velvet.
- `gold-600` is a border on paper.
- `gold-800` is text on `gold-soft`.
- `gold-300` is an eyebrow on velvet.

Rules:
- On paper, vermilion is the only action colour.
- On velvet:
  - the action fill is `gold-400` with ink text, and only when the action buys or unlocks something
  - every other velvet action is a `velvet-ink` outline button
- Gold always means paid: VIP/Premiere badges, the plan emphasis ring, crown, keepsake, the unlock celebration, and locked-photo badges. It is never decoration on free surfaces.
- Violet exists only inside card themes (royal, midnight), never in chrome. The old violet premium backgrounds (#070412, #120826) are replaced by velvet.
- **No gradient fills** on buttons, text or panels. Two exceptions:
  - static radial "candle glow" layers behind velvet rooms, e.g. `radial-gradient(60% 50% at 50% 0%, rgba(255,178,62,.10), transparent 70%)`
  - card-theme assets in `themes.css`
- Text contrast is at least 4.5:1; UI component contrast is at least 3:1. Check every new pairing.

## 5. Typography

- **Display:** Bricolage Grotesque (`font-display`), for headlines and prices. Use `text-wrap: balance`.
- **Body/UI:** Geist (`font-sans`). Use `text-wrap: pretty` on paragraphs.
- Only Bricolage and Geist are preloaded. The card-theme fonts (Playfair, Fredoka, Quicksand, Press Start 2P, VT323, Lato, Inter) are product assets: they load lazily (`preload:false`) and never appear in marketing chrome.

| Token (Tailwind `text-*`) | Value |
|---|---|
| `display-xl` (h1) | `clamp(2.5rem, 1.5rem + 4.5vw, 4.75rem)`, line-height .98, tracking -0.035em, weight 800 (about 41px at 375, 76px at 1280) |
| `display-l` (h2) | `clamp(2rem, 1.4rem + 2.6vw, 3.25rem)`, lh 1.02, -0.03em, 800 |
| `display-m` (h3, plan names) | `clamp(1.375rem, 1.15rem + 1vw, 1.875rem)`, lh 1.1, -0.02em, 700 |
| `price` | `clamp(2.5rem, 1.75rem + 3vw, 4rem)`, weight 800, `tabular-nums` |
| `body-l` / `body` / `small` / `micro` | 1.125rem/1.6 · 1rem/1.6 · .875rem/1.5 · .75rem/1.4 |
| `eyebrow` | .72rem, weight 600, uppercase, tracking .16em; `brand-600` on paper, `gold-300` on velvet |

Rules:
- `micro` is for meta text only, never for an interactive label. Nothing under 12px anywhere.
- Form inputs are at least 16px, so iOS does not zoom on focus.
- At most 3 eyebrows per page.
- Headlines are at most 2 lines on desktop; sub-copy is at most 20 words.

## 6. Space, radii, elevation, texture

- **Spacing:**
  - 4px grid.
  - Section rhythm alternates `py-24` / `py-16` on desktop and `py-16` / `py-12` on mobile.
  - Use scale contrast between sections: not every section uses the same h2 size and left alignment.
- **Radii:**
  - 8px: chips
  - 12px: inputs and small buttons
  - 16px: tiles
  - 24px: cards (`rounded-card`)
  - 32px: sheet tops and phone frames (`rounded-sheet`)
  - full: pill CTAs
- **Elevation:**

  | Token | Value / meaning |
  |---|---|
  | `shadow-soft` | e1 |
  | `shadow-lift` | e2 |
  | `shadow-sheet` | `0 -8px 40px -12px rgba(28,25,23,.28)` |
  | `shadow-glow-flame` | primary hover: `0 12px 28px -12px rgba(197,64,26,.55)` |
  | `shadow-glow-gold` | paid emphasis: `0 0 0 1px rgba(242,193,78,.6), 0 20px 48px -20px rgba(242,193,78,.5)` |

  **Shadows are never animated.** Animate the opacity of a pseudo-element that carries the shadow.
- **Texture:**
  - A static paper grain on `body`: an inline SVG `feTurbulence` data-URI, 128px tile, 2.5% opacity.
  - Velvet grain at 4% inside `.room-velvet`.
  - Never a fixed overlay; no `mix-blend-mode`.

## 7. Motion language

### Principles
1. **Things are lit, not slid.** An entrance is opacity plus a 16–24px rise plus scale .98→1.
2. **Gifts have weight.** Anything you touch answers with a spring (press scale .97, release spring).
3. **Celebration is earned.** Confetti fires only when:
   - the gift is opened
   - the candles are blown out
   - a card is created
   - a plan is unlocked
   - a secret gift is revealed

   It is never ambient.
4. **Loops are rationed.**
   - At most 2 infinite animations visible on marketing pages.
   - At most 6 in a card-page viewport.
   - All of them pause off-screen and when the tab is hidden.
5. **Nothing interactive starts hidden.** A control is never at opacity 0 and never waits on an animation before it can be clicked. The Playwright suite runs with `reducedMotion: 'reduce'`.

### Tokens
CSS variables are in `globals.css`. They are mirrored in `src/lib/motion.js` (`EASE`, `DUR`, `SPRING`) and in the Tailwind `ease-*` / `duration-*` utilities.

| Token | Value | Use |
|---|---|---|
| `--ease-out` (`ease-expo`) | cubic-bezier(0.16,1,0.3,1) | entrances, sheets, steps |
| `--ease-in` (`ease-expo-in`) | cubic-bezier(0.5,0,0.75,0) | exits |
| `--ease-inout` (`ease-morph`) | cubic-bezier(0.65,0,0.35,1) | morphs, crossfades |
| `--ease-loop` (`ease-loop`) | cubic-bezier(0.37,0,0.63,1) | breathing loops |
| `--ease-std` (`ease-std`) | cubic-bezier(0.2,0,0,1) | colour and size changes |

Durations:

| Name | Value |
|---|---|
| press | 90ms |
| hover/toggle | 160ms |
| UI state | 240ms |
| step | 320ms |
| sheet | 380ms |
| reveal | 560ms |
| cinematic | 900–1400ms |

An exit takes about 60% of its entrance.

Stagger: 60ms per child, at most 6 children (360ms in total).

framer-motion springs (`SPRING` in motion.js):

| Spring | stiffness | damping | mass |
|---|---|---|---|
| press | 600 | 32 | .6 |
| snappy | 420 | 34 | – |
| sheet | 380 | 36 | .9 |
| gentle | 180 | 24 | – |
| celebrate | 500 | 18 | – |

`celebrate` is the only spring that overshoots, and it is reserved for celebration moments.

### Library allocation

| Layer | Use it for | Never |
|---|---|---|
| **CSS** (about 70% of all motion) | <ul><li>hovers and presses</li><li>loops: flame, gift wiggle, eq bars</li><li>scroll-driven reveals: `[data-reveal]` with `animation-timeline: view()` inside `@supports`</li><li>the hero demo scenes</li><li>sticky bars</li><li>skeletons</li><li>view-transition CSS</li></ul> | animating box-shadow, filter, background-position, width, height or top |
| **framer-motion** | <ul><li>create-flow step transitions</li><li>sheets with drag-to-dismiss</li><li>`Reorder` for photos</li><li>`layoutId` highlights</li><li>hearts burst</li><li>lightbox swipe</li></ul> | Any component in the homepage first-load path: hero, nav, proof strip, sticky bar, theme rail, journey, showcase, pricing ladder. framer may load only inside lazy islands: the generator chunk, sheets opened on demand, the card page, `/premium`. |
| **React `<ViewTransition>`** (through `PageTransition`) | a crossfade between marketing and hub routes | slides with blur on mobile |
| **GSAP** | `/premium` only (existing timelines, SplitText), imported dynamically | `/`, the hubs, the card page |
| **canvas-confetti** | only through `celebrate()`, which imports it dynamically, runs it in a worker, and uses the theme palette | static imports |
| **Canvas** | `Ambience` on paid cards (one viewport-sized canvas); the `/premium` starfields, paused off-screen | marketing pages |

### Signature moments

| Moment | Where | Spec |
|---|---|---|
| **The Unwrap** | home hero (`HeroStage`) | A 9s CSS loop driven by `data-scene`:<ul><li>gift breathes</li><li>ghost tap ring</li><li>lid lifts (y -28, rotate -12°, 520ms spring easing)</li><li>ribbon halves slide out</li><li>16 CSS confetti pieces</li><li>"Happy Birthday" rises</li><li>the name staggers in at 45ms per letter</li><li>the cake rises</li><li>a wind ring, then the flames go out with smoke</li><li>a "Wish made" chip</li><li>a polaroid slides in</li><li>300ms crossfade back to the start</li></ul>It runs only while at least 40% visible and the tab is visible; it does not autoplay under `saveData`. Under reduced motion it shows the final frame. |
| **Step ribbon** | create flow | A 2px brand line `scaleX` on the snappy spring. Steps enter at x 24·dir over 320ms and exit at x -16·dir over 160ms. |
| **Wrapping your surprise** | Generate | Full-screen overlay. An SVG ribbon draws (stroke-dashoffset, 900ms), with a progress ring for uploads, then a bow. |
| **Card sealed** | post-create sheet | Their mini card drops in on the celebrate spring. A wax seal stamps it (scale 1.4→1 with an 80ms squash). Then theme-palette confetti, then the share actions stagger in. |
| **Lights up** | plan unlocked | The preview crossfades from free to their pick. A single 900ms gold sweep passes. The crown drops on the celebrate spring. Gold confetti fires. |
| **Gift open** | card | In order:<ol><li>haptic</li><li>box squash .92 (90ms)</li><li>lid flies off (y -120, rotate -18, 360ms)</li><li>accent light burst (scale 0→3, opacity .8→0, 500ms)</li><li>confetti</li><li>"Happy Birthday" rises</li><li>name letters at 40ms each</li><li>message sentence by sentence at 120ms each</li></ol> |
| **Candles out** | card | The blow controls sit over the bottom of the cake card, so the flames going out is always on screen. Flames scale to 0 in 220ms, smoke rises 72px over 1.2s, then haptic [20,40,20] and confetti. |
| **Midnight unlock** | card, Premiere | A countdown gate shows "Opens in HH:MM:SS". At zero: the seal cracks, a light burst, then the gift gate. |

### Reduced motion (`prefers-reduced-motion: reduce`)

| Surface | Behaviour |
|---|---|
| Scroll reveals, rail tilt, pricing ignite | Off. Content is static and visible. |
| Hero demo | Shows the final frame (lit cake, name). Taps swap state instantly. |
| Steps, sheets, gift open | Opacity only, 120ms, no drag. Use framer `MotionConfig reducedMotion="user"` or `duration: 0`. |
| Confetti | `celebrate()` does nothing. Show a static sparkle badge plus text instead. |
| Loops (flame, wiggle, eq, sheen) | `animation: none`. Flames stay lit and static. |
| View transitions | Off. |
| Ambience canvases | One static frame. |
| Haptics | Still on (they are not visual motion). |

### Haptics
`haptic(kind)` in motion.js. It feature-detects `navigator.vibrate` (Android only) and never fires on page load.

| kind | pattern |
|---|---|
| tap | 8ms |
| select | 10ms |
| open | 30ms |
| candles | [20,40,20] |
| success | [12,60,24] |

## 8. Component catalog (foundation; never fork these)

### UI primitives (`src/components/ui/`)
- `Button`
  - variants: primary, secondary, ghost, vip, velvet, whatsapp
  - sizes: md (44px), lg (56px)
  - a loading state that keeps the button's width
- `FlameSpinner`
- `Sheet`
  - below 768px: a bottom sheet with drag-to-dismiss
  - from 768px: a centred dialog
  - focus trap, Escape to close, scroll lock, focus returned to the trigger, mounts only while open
- `StickyActionBar`
- `toast()` and `<Toaster/>`
- `Segmented`
- `Skeleton`
- `Price` and `PriceToggle` (region-aware price labels)
- `CountUp`
- `PageTransition`
- `VoiceRecorder`

### Real previews
- `src/components/card-preview/CardPreview.js`: a hook-free `[data-theme]` render of a card.
  - modes: gift, reveal, cake, full
  - free/paid variants
  - `data-part` hooks for choreography
  - every preview on the site is this component, never a screenshot

### Pricing (`src/components/pricing/`)
- `PlanCard`, `PlanFeatureMatrix` and `TrustRow`, all driven by `src/lib/pricing.js`.

### Utility classes in `globals.css`
| Class | Purpose |
|---|---|
| `.press` | press feedback |
| `.hover-lift` | hover lift |
| `[data-reveal]` + `--i` | scroll-driven reveal with stagger |
| `.room-velvet` | velvet room background |
| `.card-velvet` | raised card on velvet |
| `.eyebrow` / `.eyebrow-velvet` | eyebrows on paper / velvet |
| `.skeleton` / `.skeleton-sheen` | skeleton blocks and sheen |
| `.snap-rail` / `.snap-item` | horizontal snap rails |
| `.safe-pb` / `.safe-pt` | safe-area padding |
| `.gold-ignite` | one-time gold ring |
| `.sheen-once` | one-time sheen |
| `.tabular` | tabular numbers |
| `[data-offscreen]` | pauses animations |
| `html[data-tier="low"]` hooks | low-power device tier |

## 9. Mobile rules

- **Touch targets:** at least 44×44px. Primary CTA 56px tall. Inputs 52px tall with 16px text.
- **Safe areas:** `viewportFit: 'cover'`. Every fixed or sticky bar pads with `env(safe-area-inset-*)`.
- **Sticky layering:**

  | Element | Position |
  |---|---|
  | SiteNav | 64px, `top-0`, `z-50` |
  | create StepStrip | 56px, `top-16`, `z-40` |
  | bottom bars | 64–72px plus the safe area |

  - **Only one bottom bar is ever visible.** The marketing sticky CTA hides while `#create` is in view, once creation has started, and while the keyboard is open (detected with `visualViewport`). It also steps aside over the final CTA (`[data-sticky-zone="hide"]`, which has the same two actions) and takes the velvet skin over the velvet band (`[data-sticky-zone="velvet"]`: velvet-outline "Create a free card", gold-outline plans chip).
  - The phone nav menu does **not** lock scroll: locking `<body>` overflow turns `<body>` into the scroll container and the sticky header (with the menu inside it) sticks to `<body>` and leaves the screen. A press outside the header closes the menu; its scrim sits above the sticky bar (`z-[45]`).
- **Toasts** appear top-centre below the nav on mobile and bottom-right on desktop.
- **Sheets** open from the bottom on phones and can be dragged down to dismiss. They mount only while open.
- **Horizontal rails** use scroll-snap, have 24px end padding, and show a progress affordance (dots or a bar). Never rely on a hidden overflow scroll.
- **No hover-only affordances.** Anything shown on hover is also visible on touch.
- **Viewport height:** use `100dvh` for full-screen gates (card gift gate, midnight countdown, `/premium` seal).
- **Blur:** no `backdrop-filter` on large or scrolling surfaces on touch devices.
  - SiteNav is solid `paper` at every pointer (a translucent bar turns grey over the velvet rooms).
  - `.theme-card` blur is at most 8px, and is off on the low tier.
- **Layout:** wide tables become stacked cards below `md`. Long below-the-fold sections (wish library, comparison, FAQ) use `content-visibility: auto; contain-intrinsic-size: auto 900px`.

## 10. Performance rules and budgets

**Target device:** a Redmi Note-class phone at 4x CPU throttling on slow 4G.

**Homepage `/` budgets:**

| Metric | Budget |
|---|---|
| LCP | under 2.5s (target 2.0s); the h1 text is the LCP element |
| CLS | under 0.05 |
| INP | under 200ms (target 150ms) |
| First-load JS (excluding the lazily loaded generator chunk) | at most 170KB gzip |
| Generator chunk (~110KB gzip with framer-motion) | never in the first seconds: loaded on intent (hero-name focus, a prefill CTA, `#create` deep links, `#create` within 15% of a screen), else warmed at idle after `load` (5s later on `html[data-tier=low]` or below 4g; never under Data Saver or 2g) |
| Decorative images | sized to their slot: the sample photo ships as a 240px WebP (`/sample-memory-240.webp`, 12KB) for ≤120px thumbnails |
| GSAP and framer-motion | not in the first load |

**Card `/b/[id]`:**
- The first paint is the server-rendered gift gate.
- No audio downloads before the gift is tapped (`preload="none"`).
- At most 6 infinite animations.
- Canvases are viewport-sized with DPR at most 1.5.
- No DB fetch on recipient views beyond ISR.

**What may animate:** transform and opacity only. Exceptions:
- SVG `stroke-dashoffset` on at most 3 small paths at once
- `clip-path` inside view-transition snapshots

**Layer and loop hygiene:**
- `will-change` is added only while an animation runs and removed on `animationend`. At most 8 promoted layers in a viewport.
- Off-screen pausing: an IntersectionObserver sets `[data-offscreen]`, and `[data-offscreen] * { animation-play-state: paused }`. Canvases also pause on `visibilitychange`.

**Low device tier:** `html[data-tier="low"]` is set before paint by an inline script in `layout.js`. It applies when any of these is true:
- `hardwareConcurrency` ≤ 4
- `deviceMemory` ≤ 4
- `saveData` is on

On the low tier: DPR 1, 30fps canvases, half the confetti, no ambience canvas, no `backdrop-filter`.

**Images:**
- `loading="lazy"` and `decoding="async"` everywhere except the LCP element.
- No `priority` on decorative hero art.

**Dependencies:** no new runtime dependencies. framer-motion, gsap, lucide-react and canvas-confetti are already installed.

**Kill list** (remove on sight):

| Item | Replace with |
|---|---|
| `animate-pulse` in chrome | remove |
| box-shadow pulse rings | a pseudo-element ring animated with scale and opacity |
| infinite `background-position` shimmer (`.animated-gradient-text`, `.pro-shimmer-text`, `.animated-page-bg`, `.prm-gold-text` loop) | play once |
| static `will-change` on loops | remove |
| emoji balloons on marketing pages | remove |
| `blur-3xl` glow blobs in modals | remove |
| GSAP on `/` | remove |

## 11. Accessibility

- **Accessible names in the e2e registry** (`sharedContracts` §19) are frozen.
  - Decorative previews are `aria-hidden`; their controls carry explicit `aria-label`s.
- **Dialogs and sheets:**
  - `role="dialog"`, `aria-modal`, `aria-labelledby`
  - focus trap and Escape to close
  - focus returns to the trigger
  - body scroll lock
- **Live regions:** status lines (theme pick, upload progress, payment state) and toasts use `aria-live="polite"`; errors use `assertive`.
- **Focus ring:** 2px `brand-600` with a 2px offset on paper; `gold-300` on velvet. Never remove outlines without replacing them.
- **Headings:**
  - One h1 per page.
  - Previews never contain headings (use `<p>`).
  - On the homepage, the generator's step titles are h3 under the `#create` h2.

## 12. Copy, honesty and anti-slop

**Never:**
- fake stats, ratings, testimonials or "most popular" labels without data
- MRP strike-throughs, "% OFF", "launch offer", "ends soon", or timers on prices
- "unlimited" claims that the code caps
- price strings hard-coded outside `src/lib/pricing.js` and `src/lib/payments.js`

**Social proof:**
- Only from `/api/public-stats`.
- Rounded **down** to the nearest 100.
- Shown only above a threshold: cards in the last 30 days at least 500; loves at least 500; upgrades at least 100. Otherwise omit it.

**Scarcity:** only when it is a fact computed from the card ("Their birthday is in 2 days").

**Recipients never see** a price, a lock, an upgrade prompt or a paywall. All of those are for the owner only.

**Chrome:**
- No emoji in chrome. Emoji are fine inside card content and in WhatsApp message text.
- Icons are lucide-react at `strokeWidth={1.75}`.
- No glassmorphism on marketing chrome.
- No rows of 3 equal cards: use asymmetric spans.
- At most 3 eyebrows per page.
- CTA labels carry one intent verb ("Create", "Start", "Unlock", "Send").

**Voice:** warm and plain, second person, India-first (₹ first, UPI named), never cute in error messages.

## 13. Free vs paid truth (summary; `src/lib/entitlements.js` is authoritative)

| | Free | VIP ₹49 | Premiere ₹99 | Group ₹149 |
|---|---|---|---|---|
| Gift reveal, message, candles, confetti, hearts, WhatsApp link | yes | yes | yes | yes |
| Looks | 2 (Fun & Colorful, Classic Ivory) | all 10 | all 10 | all 10 |
| Songs | Classic or none | 12 | 12 | 12 |
| Photos shown | 3 (12 can be uploaded) | 12, kept forever | 12, kept forever | 12, kept forever |
| Keepsake image, change look anytime, no BirthdayGen promos on their card | – | yes | yes | yes |
| Opens at 12:00 AM with countdown, voice note, birthday film, secret gift scratch card, open receipt, scheduled delivery | – | – | yes | yes |
| Contributor link, wishes wall, hide wishes | – | – | – | yes |

- International prices: $1.99 / $3.99 / $4.99.
- The Love Letter Universe (`/premium`, ₹99 / $3.99) is a separate product for partners and anniversaries.
- Free photos are removed 7 days after the birthday unless the yearly reminder is on.

## 14. Test contract

Never change an accessible name, id, role or copy string listed in `sharedContracts` §19 without the QA package updating the spec in the same branch. Under `reducedMotion: 'reduce'`, every flow must complete with no waits on animation.
