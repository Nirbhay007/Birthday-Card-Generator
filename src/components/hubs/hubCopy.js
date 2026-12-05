/**
 * The hub templates' own strings, beside the shared table in src/lib/i18n/ui.js
 * (which holds the labels every hub uses: Copy, FAQ title, countdown...).
 * These are the longer phrases only the templates need: the card panel, the
 * wish-card labels, the jump list. Server-only: nothing here reaches a client
 * bundle except as props.
 *
 * Same glossary as ui.js: surprise → सरप्राइज़, card → कार्ड, free → फ्री;
 * Hinglish is typed the way people type it, no diacritics.
 */
import { ui } from '@/lib/i18n/ui';

const COPY = {
    en: {
        jumpTo: 'Jump to a section',
        wishesHelp: 'Copy one, or tap Use in card to start their card with it.',
        wishesHelpCopyOnly: 'Tap Copy, then paste it into WhatsApp or a message.',
        copyAria: 'Copy wish to clipboard',
        copyFailed: 'Could not copy',
        copyFailedHint: 'Press and hold the text to copy it instead.',
        turnIntoCard: 'Turn it into a card',
        tags: 'Tags',
        birthdayTitle: 'Turn these words into a birthday surprise',
        birthdaySub: 'A gift box they tap open, your words inside, and candles they blow out for real. Free, in about a minute.',
        panelFoot: 'No signup · A WhatsApp-ready link · Upgrade only if you want to',
        occasionTitle: 'Turn these wishes into a {name} card',
        occasionSub: 'Your words, a card they tap open, and a moment to celebrate together. Free, in about a minute.',
        birthdayNudge: 'Making a birthday card?',
        birthdayNudgeCta: 'Make a free birthday card',
        exploreTitle: 'Explore more',
        guideLabel: 'Guide',
    },
    hi: {
        jumpTo: 'किसी हिस्से पर जाएं',
        wishesHelp: 'कोई भी संदेश कॉपी करें, या "कार्ड में डालें" दबाकर उसी से अपना कार्ड शुरू करें।',
        wishesHelpCopyOnly: '"कॉपी करें" दबाएं, फिर WhatsApp या मैसेज में चिपका दें।',
        copyAria: 'यह संदेश कॉपी करें',
        copyFailed: 'कॉपी नहीं हो पाया',
        copyFailedHint: 'इसके बजाय संदेश को दबाकर रखें और कॉपी करें।',
        turnIntoCard: 'इसे कार्ड बनाएं',
        tags: 'टैग',
        birthdayTitle: 'इन शब्दों को जन्मदिन का सरप्राइज़ बना दें',
        birthdaySub: 'एक गिफ्ट बॉक्स जिसे वो खुद खोलें, अंदर आपके शब्द, और ऐसी मोमबत्तियां जिन्हें सच में फूंककर बुझाया जाए। फ्री, करीब एक मिनट में।',
        panelFoot: 'कोई साइनअप नहीं · WhatsApp पर भेजने लायक लिंक · अपग्रेड सिर्फ़ तब, जब आप चाहें',
        occasionTitle: 'इन शुभकामनाओं को {name} का कार्ड बना दें',
        occasionSub: 'आपके शब्द, एक कार्ड जिसे वो खोलें, और साथ मिलकर जश्न मनाने का पल। फ्री, करीब एक मिनट में।',
        birthdayNudge: 'जन्मदिन का कार्ड बनाना है?',
        birthdayNudgeCta: 'फ्री जन्मदिन कार्ड बनाएं',
        exploreTitle: 'और देखें',
        guideLabel: 'गाइड',
    },
    hinglish: {
        jumpTo: 'Kisi section par jaayein',
        wishesHelp: 'Koi bhi message copy karein, ya "Card mein daalein" dabakar usi se apna card shuru karein.',
        wishesHelpCopyOnly: '"Copy karein" dabayein, phir WhatsApp ya message mein paste kar dein.',
        copyAria: 'Yeh message copy karein',
        copyFailed: 'Copy nahi ho paya',
        copyFailedHint: 'Iske bajaye message ko dabaye rakhein aur copy karein.',
        turnIntoCard: 'Ise card bana dein',
        tags: 'Tags',
        birthdayTitle: 'In words ko birthday surprise bana dein',
        birthdaySub: 'Ek gift box jo woh khud kholein, andar aapke words, aur aisi candles jinhe sach mein phoonk kar bujhaya jaye. Free, lagbhag ek minute mein.',
        panelFoot: 'Signup nahi chahiye · WhatsApp-ready link · Upgrade sirf tab jab aap chahein',
        occasionTitle: 'In wishes ko {name} card bana dein',
        occasionSub: 'Aapke words, ek card jo woh kholein, aur saath mein celebrate karne ka pal. Free, lagbhag ek minute mein.',
        birthdayNudge: 'Birthday card banana hai?',
        birthdayNudgeCta: 'Free birthday card banayein',
        exploreTitle: 'Aur dekhein',
        guideLabel: 'Guide',
    },
};

/** The template strings of a language (English for an unknown one). */
export function hubCopy(lang) {
    return COPY[lang] || COPY.en;
}

/** The labels the wish-card island needs, as plain props: { copy, copied, copyAria, ... }. */
export function wishLabels(lang) {
    const s = ui(lang);
    const c = hubCopy(lang);
    return {
        copy: s.copy,
        copied: s.copied,
        copyAria: c.copyAria,
        copyFailed: c.copyFailed,
        copyFailedHint: c.copyFailedHint,
        turnIntoCard: c.turnIntoCard,
        tags: c.tags,
        use: s.useInCard,
    };
}

/** '{name}' filled in a template string. */
export function fillName(template, name) {
    return String(template).split('{name}').join(name);
}

const DATE_LOCALE = { en: 'en-IN', hi: 'hi-IN', hinglish: 'en-IN' };

/** 'Friday 25 December 2026' for a YYYY-MM-DD date, in UTC so it never shifts with the server's zone. */
export function formatHubDate(date, lang = 'en') {
    try {
        return new Intl.DateTimeFormat(DATE_LOCALE[lang] || 'en-IN', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
        }).format(new Date(`${date}T00:00:00Z`));
    } catch {
        return date;
    }
}

/** The free tools hubs may link to: slug → label (the tools are in English in every language). */
export const TOOL_LABELS = {
    'age-calculator': 'Age calculator',
    'birthday-countdown': 'Birthday countdown',
};
