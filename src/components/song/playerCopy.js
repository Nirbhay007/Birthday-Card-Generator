/**
 * The words on the recipient's song card, the lyric player and the status
 * video. Kept apart from lib/songs/copy.js (the studio's words) so a card page
 * that plays a song never downloads the studio's strings.
 *
 * The card picks Hindi when the song is sung in Hindi, English otherwise.
 * Recipients never see a price or a sales line, so none appear here.
 *
 * Pure: no imports.
 */

function fmt(text, vars = {}) {
    return String(text ?? '').replace(/\{(\w+)\}/g, (whole, key) => (vars[key] === undefined || vars[key] === null ? whole : String(vars[key])));
}

const EN = {
    cardTitle: 'A song for {name}',
    cardTitleNoName: 'A song for you',
    from: 'from {from}',
    ai: 'Lyrics and music made with AI',
    singAlong: 'Sing along',
    saveMp3: 'Save the MP3',
    makeVideo: 'Make a status video',
    playing: 'Playing',
    paused: 'Paused',
    play: 'Play the song',
    pause: 'Pause the song',

    lyricsTitle: 'Lyrics',
    close: 'Close lyrics',
    loading: 'Loading the lyrics…',
    loadError: 'The synced lyrics could not load.',
    retry: 'Try again',
    plain: 'Plain lyrics',
    plainHint: 'Show the words without following the music',
    synced: 'Synced lyrics',
    playBtn: 'Play',
    pauseBtn: 'Pause',
    position: 'Song position',
    startFirst: 'Press play and the lyrics follow the song.',

    videoTitle: 'Status video',
    videoBody: 'A 30-second video of the chorus with the lyrics. It is made on your phone and nothing is uploaded.',
    videoMake: 'Make the video',
    videoMaking: 'Recording… {s} of {total} seconds',
    videoKeepOpen: 'Keep this screen open until it finishes.',
    videoReady: 'Your video is ready',
    videoShare: 'Share',
    videoSave: 'Save the video',
    videoAgain: 'Make it again',
    videoError: 'The video could not be made on this phone.',
    videoLoading: 'Getting the song ready…',
    videoClose: 'Close',
    videoAlt: 'Preview of the status video',
};

const HI = {
    cardTitle: '{name} के लिए एक गाना',
    cardTitleNoName: 'आपके लिए एक गाना',
    from: '{from} की तरफ़ से',
    ai: 'बोल और संगीत AI से बने हैं',
    singAlong: 'साथ गाएँ',
    saveMp3: 'MP3 सहेजें',
    makeVideo: 'स्टेटस वीडियो बनाएँ',
    playing: 'बज रहा है',
    paused: 'रुका हुआ है',
    play: 'गाना चलाएँ',
    pause: 'गाना रोकें',

    lyricsTitle: 'बोल',
    close: 'बोल बंद करें',
    loading: 'बोल लोड हो रहे हैं…',
    loadError: 'संगीत के साथ चलने वाले बोल लोड नहीं हो सके।',
    retry: 'फिर कोशिश करें',
    plain: 'सादे बोल',
    plainHint: 'संगीत के साथ चले बिना सिर्फ़ शब्द दिखाएँ',
    synced: 'संगीत के साथ चलते बोल',
    playBtn: 'चलाएँ',
    pauseBtn: 'रोकें',
    position: 'गाने में स्थान',
    startFirst: 'चलाएँ दबाएँ, बोल गाने के साथ चलेंगे।',

    videoTitle: 'स्टेटस वीडियो',
    videoBody: 'कोरस और बोल के साथ 30 सेकंड का वीडियो। यह आपके फ़ोन पर ही बनता है, कुछ अपलोड नहीं होता।',
    videoMake: 'वीडियो बनाएँ',
    videoMaking: 'रिकॉर्ड हो रहा है… {total} में से {s} सेकंड',
    videoKeepOpen: 'पूरा होने तक यह स्क्रीन खुली रखें।',
    videoReady: 'आपका वीडियो तैयार है',
    videoShare: 'शेयर करें',
    videoSave: 'वीडियो सहेजें',
    videoAgain: 'दोबारा बनाएँ',
    videoError: 'इस फ़ोन पर वीडियो नहीं बन सका।',
    videoLoading: 'गाना तैयार हो रहा है…',
    videoClose: 'बंद करें',
    videoAlt: 'स्टेटस वीडियो का पूर्वावलोकन',
};

/** Copy for the song's language: Hindi songs get Hindi chrome, everything else English. */
export function getPlayerCopy(language) {
    return language === 'hi' ? HI : EN;
}

export { fmt };
