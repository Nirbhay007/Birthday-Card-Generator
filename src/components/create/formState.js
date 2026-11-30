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
});

export const DRAFT_KEY = 'birthdaygen-draft-v1';
