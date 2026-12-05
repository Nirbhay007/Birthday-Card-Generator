/**
 * Interface strings of the Hindi and Hinglish hubs (English alongside, so one
 * template serves all three). Import it from server components only: the
 * strings must never reach a client bundle; pass what a client island needs as props.
 *
 * Glossary: surprise → सरप्राइज़, card → कार्ड, free → फ्री, wishes → शुभकामनाएं/संदेश;
 * VIP, Premiere, Group card and Birthday Pass stay Latin. Hindi is natural
 * spoken Hindi; Hinglish is typed the way people type it, no diacritics.
 *
 * `{n}` and `{name}` are filled by t(). Pure (no imports).
 */
export const UI = {
    en: {
        copy: 'Copy',
        copied: 'Copied',
        useInCard: 'Use in card',
        ctaCard: 'Make a free card',
        ctaCardFor: 'Make a free {name} card',
        cardMakerNote: 'The card maker is in English. Your message stays as you wrote it.',
        wishCount: '{n} wishes',
        readWishes: 'Read the {n} wishes',
        crumbHome: 'Home',
        crumbWishes: 'Wishes',
        crumbOccasions: 'Occasions',
        tipsTitle: 'Tips for the perfect message',
        faqTitle: 'Questions people ask',
        relatedTitle: 'More to explore',
        relatedWishes: 'More wishes',
        relatedOccasions: 'Occasions',
        relatedTools: 'Free tools',
        allWishes: 'All wishes',
        allOccasions: 'All occasions',
        landingWishes: 'Wishes for every person',
        landingOccasions: 'Festivals and occasions',
        switchLang: 'Language',
        countdownDays: '{n} days to go',
        countdownToday: 'Today',
        countdownTomorrow: 'Tomorrow',
        dateExpected: 'Expected date, confirmed by the moon',
        registers: { aap: 'Respectful (aap)', tum: 'Warm (tum)', tu: 'Playful (tu)' },
    },
    hi: {
        copy: 'कॉपी करें',
        copied: 'कॉपी हो गया',
        useInCard: 'कार्ड में डालें',
        ctaCard: 'फ्री कार्ड बनाएं',
        ctaCardFor: '{name} का फ्री कार्ड बनाएं',
        cardMakerNote: 'कार्ड मेकर अंग्रेज़ी में है। आपका संदेश वैसा ही रहेगा जैसा आपने लिखा है।',
        wishCount: '{n} शुभकामनाएं',
        readWishes: '{n} शुभकामनाएं पढ़ें',
        crumbHome: 'होम',
        crumbWishes: 'शुभकामनाएं',
        crumbOccasions: 'त्योहार और मौके',
        tipsTitle: 'बेहतरीन संदेश के लिए सुझाव',
        faqTitle: 'अक्सर पूछे जाने वाले सवाल',
        relatedTitle: 'और देखें',
        relatedWishes: 'और शुभकामनाएं',
        relatedOccasions: 'त्योहार और मौके',
        relatedTools: 'फ्री टूल',
        allWishes: 'सभी शुभकामनाएं',
        allOccasions: 'सभी मौके',
        landingWishes: 'हर रिश्ते के लिए शुभकामनाएं',
        landingOccasions: 'त्योहार और खास मौके',
        switchLang: 'भाषा',
        countdownDays: '{n} दिन बाकी',
        countdownToday: 'आज है',
        countdownTomorrow: 'कल है',
        dateExpected: 'अनुमानित तारीख, चांद दिखने पर पक्की होती है',
        registers: { aap: 'आप (सम्मान के साथ)', tum: 'तुम (अपनापन)', tu: 'तू (दोस्ताना मज़ाक)' },
    },
    hinglish: {
        copy: 'Copy karein',
        copied: 'Copy ho gaya',
        useInCard: 'Card mein daalein',
        ctaCard: 'Free card banayein',
        ctaCardFor: 'Free {name} card banayein',
        cardMakerNote: 'Card maker English mein hai. Aapka message waisa hi rahega jaisa aapne likha hai.',
        wishCount: '{n} wishes',
        readWishes: '{n} wishes padhein',
        crumbHome: 'Home',
        crumbWishes: 'Wishes',
        crumbOccasions: 'Tyohaar aur mauke',
        tipsTitle: 'Perfect message ke liye tips',
        faqTitle: 'Aksar pooche jaane wale sawaal',
        relatedTitle: 'Aur dekhein',
        relatedWishes: 'Aur wishes',
        relatedOccasions: 'Tyohaar aur mauke',
        relatedTools: 'Free tools',
        allWishes: 'Saari wishes',
        allOccasions: 'Saare mauke',
        landingWishes: 'Har rishte ke liye wishes',
        landingOccasions: 'Tyohaar aur khaas mauke',
        switchLang: 'Bhasha',
        countdownDays: '{n} din baaki',
        countdownToday: 'Aaj hai',
        countdownTomorrow: 'Kal hai',
        dateExpected: 'Andaza hua date, chaand dikhne par pakki hoti hai',
        registers: { aap: 'Aap (izzat ke saath)', tum: 'Tum (apnapan)', tu: 'Tu (dost wala mazaak)' },
    },
};

/** The string table of a language (English for an unknown one). */
export function ui(lang) {
    return UI[lang] || UI.en;
}

/** One string with {n} / {name} filled in: t('hi', 'wishCount', { n: 40 }). */
export function t(lang, key, vars = {}) {
    const value = ui(lang)[key] ?? UI.en[key];
    if (typeof value !== 'string') return '';
    return value.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}
