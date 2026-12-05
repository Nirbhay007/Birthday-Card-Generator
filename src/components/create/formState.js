/**
 * The empty card the create flow starts from. Shared by the container (boot,
 * draft restore) and CreateForm ("Start a new card", a hero name for a
 * different person), so a fresh card is always the same shape.
 */
export const EMPTY_FORM = Object.freeze({
    recipientName: '',
    relationship: '',
    birthdayDate: '',
    age: '',
    senderName: '',
    message: '',
    theme: 'fun',
    music: 'classic',
    photos: [],
    // Premiere inputs, captured free and saved with the card.
    voice: null, // { blob, url, mimeType, durationMs } | null
    revealAtMidnight: false,
    secretGift: '',
    // The sky the night they were born: a client Born ({ on, time, tz, place } | null).
    born: null,
    // How the card opens: an EDITION_IDS id; 'classic' is the Gift box.
    edition: 'classic',
    // Paper plane only: a city from the catalogue ({ id, n, cc, lat, lng, ... } | null).
    fromPlace: null,
    toPlace: null,
    // Occasion cards (behind OCCASION_CARDS_ENABLED): null is a birthday; cardLang 'hi' is the Hindi greeting.
    occasion: null,
    cardLang: null,
});

export const DRAFT_KEY = 'birthdaygen-draft-v1';

// sessionStorage flag the "Their own song" tile sets (create/MusicRail.js):
// once the card exists, the creator goes to the song studio, not the card.
export const SONG_INTENT_KEY = 'bgen_song_intent';
