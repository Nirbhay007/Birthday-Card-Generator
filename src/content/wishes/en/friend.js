const hub = {
    slug: 'friend',
    lang: 'en',
    kind: 'relationship',
    review: { status: 'approved', by: 'live before v3', on: '2026-12-05' },
    updated: '2026-12-05',
    nav: 'Friend',
    h1: 'Birthday Wishes for Friend',
    title: 'Birthday Wishes for Friend: {n} Warm, Funny & Simple',
    description: '{n} birthday wishes for a friend: warm lines for work friends, funny ones for the group chat and notes for old friends. Copy one or make a free card.',
    short: 'Warm, simple and funny birthday wishes for work friends, school friends, neighbours and everyone in between.',
    intro: [
        'Not every friend is a best friend, and that is fine. Some are work friends who save you a seat at lunch, school friends you see at reunions, gym friends, neighbours, or the batchmate who somehow still remembers your birthday.',
        'These wishes are warm without being over the top, so they suit a friend you see every day just as well as one you meet once a year. Choose a short line for a quick message, or something longer if it has been a while since you last spoke.',
    ],
    generator: { relationship: 'Friend', theme: 'fun', occasion: null },
    preview: { name: 'Rohan', theme: 'fun' },
    sections: [
        {
            id: 'short',
            title: 'Short birthday wishes for a friend',
            wishes: [
                {
                    id: 'friend-short-01',
                    text: 'Happy birthday! Our lunch table is lucky to have you.',
                    tags: ['Work Friend', 'Short'],
                },
                {
                    id: 'friend-short-02',
                    text: 'Happy birthday! Your gym energy deserves a cheat day and a large slice.',
                    tags: ['Gym', 'Funny'],
                },
                {
                    id: 'friend-short-03',
                    text: 'Happy birthday to a friend who makes every group plan actually happen.',
                    tags: ['Organiser', 'Warm'],
                },
                {
                    id: 'friend-short-04',
                    text: 'Happy birthday! Thanks for being the friend who always says yes to chai.',
                    tags: ['Casual', 'Sweet'],
                },
                {
                    id: 'friend-short-05',
                    text: 'Hope your birthday has great food, good company and no work calls.',
                    tags: ['Simple', 'Cheerful'],
                },
                {
                    id: 'friend-short-06',
                    text: 'Happy birthday! Our batch group is nicer with you in it.',
                    tags: ['College', 'Warm'],
                },
                {
                    id: 'friend-short-07',
                    text: 'Happy birthday to someone who makes ordinary Tuesdays feel lighter.',
                    tags: ['Sweet', 'Short'],
                },
                {
                    id: 'friend-short-08',
                    text: 'Many happy returns of the day! Treat to follow, hopefully.',
                    tags: ['Funny', 'Classic'],
                },
            ],
        },
        {
            id: 'warm',
            title: 'Warm birthday wishes for a friend',
            wishes: [
                {
                    id: 'fr-1',
                    text: 'Happy Birthday! Knowing you makes life genuinely better. Wishing you a day full of good vibes, great people, and all the things that make you smile!',
                    tags: ['Simple', 'Warm'],
                },
                {
                    id: 'fr-2',
                    text: 'Happy Birthday, friend! Here is to another year of good times, honest conversations, and memories worth keeping. Enjoy your day!',
                    tags: ['Genuine', 'Easy'],
                },
                {
                    id: 'fr-4',
                    text: 'Happy Birthday! I am really glad we are friends. May your birthday be as awesome as you are, and your year ahead be full of wins!',
                    tags: ['Casual', 'Cheerful'],
                },
                {
                    id: 'fr-5',
                    text: 'Happy Birthday to a wonderful human! Thank you for being someone who makes the world a little brighter just by being in it.',
                    tags: ['Sweet', 'Appreciative'],
                },
                {
                    id: 'friend-warm-05',
                    text: 'Happy birthday! I still think about that rainy evening when you rescued our plan with chai and a spare umbrella. Small kindnesses like that are why you are such a good friend.',
                    tags: ['Grateful', 'Warm'],
                },
                {
                    id: 'friend-warm-06',
                    text: 'Wishing you a birthday that feels as comfortable as your company. Friends like you never try too hard, and that is exactly why the rest of us love having you around.',
                    tags: ['Sincere', 'Easy'],
                },
                {
                    id: 'friend-warm-07',
                    text: 'Happy birthday to someone who listens properly, remembers the little things and never makes anyone feel left out. Hope this year is generous with you.',
                    tags: ['Kind', 'Appreciative'],
                },
                {
                    id: 'friend-warm-08',
                    text: 'Some friendships do not need daily messages to stay strong, and ours is one of them. I am grateful for that. Happy birthday, and enjoy every minute of it.',
                    tags: ['Easygoing', 'Grateful'],
                },
                {
                    id: 'friend-warm-09',
                    text: 'Happy birthday! Thank you for the lift home, the notes before the test and the honest advice when I asked for it. May this year be as helpful to you as you have been to everyone else.',
                    tags: ['Thankful', 'Genuine'],
                },
            ],
        },
        {
            id: 'funny',
            title: 'Funny birthday wishes for a friend',
            wishes: [
                {
                    id: 'friend-funny-01',
                    text: 'Happy birthday! Please accept this message in place of the cake I promised to bring. Treat is pending, friendship is not.',
                    tags: ['Funny', 'Playful'],
                },
                {
                    id: 'friend-funny-02',
                    text: 'Another birthday means another year of you pretending not to read the group chat. We know. Have a great day!',
                    tags: ['Funny', 'Group Chat'],
                },
                {
                    id: 'friend-funny-03',
                    text: 'Happy birthday to the friend who is always five minutes away, which means forty. Please reach your own party on time for once.',
                    tags: ['Funny', 'Teasing'],
                },
                {
                    id: 'friend-funny-04',
                    text: 'Happy birthday! Today you are the main character, so everyone else can please stop asking you to split the bill.',
                    tags: ['Funny', 'Playful'],
                },
                {
                    id: 'friend-funny-05',
                    text: 'You are officially older and still the friend who sends the funniest reels at midnight. Never change. Happy birthday!',
                    tags: ['Funny', 'Fond'],
                },
                {
                    id: 'friend-funny-06',
                    text: 'Happy birthday! May your phone battery last longer than the plans we keep making and cancelling.',
                    tags: ['Funny', 'Relatable'],
                },
                {
                    id: 'friend-funny-07',
                    text: 'I would have called, but I know you will not pick up until the cake is finished. Happy birthday, enjoy your day!',
                    tags: ['Funny', 'Cheeky'],
                },
                {
                    id: 'friend-funny-08',
                    text: 'Happy birthday to someone whose opinions on biryani could end friendships. Luckily ours is strong. Have a great year.',
                    tags: ['Funny', 'Foodie'],
                },
            ],
        },
        {
            id: 'old-friends',
            title: 'Birthday wishes for an old or distant friend',
            wishes: [
                {
                    id: 'fr-6',
                    text: 'Birthday cheers to you, friend! Whether we see each other every day or once a year, I always value having you in my life. Have the best day!',
                    tags: ['Long Distance', 'Meaningful'],
                },
                {
                    id: 'friend-old-friends-02',
                    text: 'We have lost count of how many months it has been, yet the first message always feels like yesterday. Happy birthday, old friend. Let us not wait for the next one to meet.',
                    tags: ['Reconnect', 'Warm'],
                },
                {
                    id: 'friend-old-friends-03',
                    text: 'Happy birthday to someone I met when life was simpler and our biggest worry was homework. I am glad we are still around to wish each other well.',
                    tags: ['Nostalgic', 'School'],
                },
                {
                    id: 'friend-old-friends-04',
                    text: 'I saw your birthday reminder and smiled at ten years of memories. Wishing you a lovely day and a good excuse to catch up soon.',
                    tags: ['Nostalgic', 'Gentle'],
                },
                {
                    id: 'friend-old-friends-05',
                    text: 'Our college days feel like another life, but you still show up in the best of my stories. Happy birthday, and thank you for being part of them.',
                    tags: ['College', 'Grateful'],
                },
                {
                    id: 'friend-old-friends-06',
                    text: 'Happy birthday! Life got busy and our calls got rare, but you are still on my list of people I am proud to know.',
                    tags: ['Honest', 'Warm'],
                },
                {
                    id: 'friend-old-friends-07',
                    text: 'You were the first friend I made in a new city, and you made it feel like home. Happy birthday, and thank you for that.',
                    tags: ['Grateful', 'Sweet'],
                },
                {
                    id: 'friend-old-friends-08',
                    text: 'Wishing you a birthday full of familiar faces and good food. If we cannot meet today, let us promise a long call this weekend.',
                    tags: ['Promise', 'Cheerful'],
                },
            ],
        },
        {
            id: 'blessings',
            title: 'Good wishes and blessings for a friend',
            wishes: [
                {
                    id: 'fr-3',
                    text: 'Wishing you the happiest birthday! You deserve all the good things coming your way. Here is to a year full of growth, adventure, and happiness!',
                    tags: ['Positive', 'Hopeful'],
                },
                {
                    id: 'friend-blessings-02',
                    text: 'May this year bring you steady health, a calm mind and plenty of reasons to take a holiday. Happy birthday to a friend who deserves all three.',
                    tags: ['Health', 'Hopeful'],
                },
                {
                    id: 'friend-blessings-03',
                    text: 'Wishing you a year of good news, good luck and even better company. May every plan you make this year work out on the first try.',
                    tags: ['Luck', 'Cheerful'],
                },
                {
                    id: 'friend-blessings-04',
                    text: 'May your career grow, your savings grow and your worries shrink. Happy birthday, and God bless you with a year you will be proud of.',
                    tags: ['Career', 'Blessing'],
                },
                {
                    id: 'friend-blessings-05',
                    text: 'Hoping the coming year gives you the promotion, the trip and the peaceful evenings you have been dreaming about. Happy birthday!',
                    tags: ['Dreams', 'Warm'],
                },
                {
                    id: 'friend-blessings-06',
                    text: 'May you have the courage to try new things, the patience when they take time and friends who cheer when they work. Happy birthday!',
                    tags: ['Growth', 'Encouraging'],
                },
                {
                    id: 'friend-blessings-07',
                    text: 'Wishing you laughter at home, success at work and a little time just for yourself. Happy birthday, and many happy returns of the day.',
                    tags: ['Balance', 'Classic'],
                },
                {
                    id: 'friend-blessings-08',
                    text: 'May the people you love stay healthy and the days ahead feel lighter. Happy birthday, my friend. You are welcome at my table any time.',
                    tags: ['Family', 'Warm'],
                },
            ],
        },
    ],
    guide: null,
    tips: [
        'Match the depth of the wish to the friendship. A casual friend gets a warm line, not a three-paragraph essay.',
        'Mention one specific thing, like the lunch group or last year\'s trek, so it does not read like a forwarded message.',
        'If it has been a while, say so and offer a catch-up. That honesty lands better than pretending nothing changed.',
        'For a work friend, keep the group message light and send the personal one privately.',
    ],
    faqs: [
        {
            q: 'What is a simple birthday wish for a friend?',
            a: 'Try "Happy birthday! Hope your day is full of good food and good people." It is short, warm and suits almost any friend. To make it personal, name one thing you enjoy about them, such as their sense of humour or the way they plan trips.',
        },
        {
            q: 'How do I wish a friend I am not very close to?',
            a: 'Keep it friendly and brief. One kind line and their name is enough, for example "Happy birthday, Meera! Hope the year ahead is a good one." Avoid inside jokes or anything too personal. A short, genuine message beats an overdone one.',
        },
        {
            q: 'How do I wish a friend I have not spoken to in years?',
            a: 'Say hello first, then wish them: "Happy birthday! It has been too long, and I was glad to be reminded. Hope you are doing well." Do not apologise at length. A warm line opens the door, and they can reply whenever they like.',
        },
        {
            q: 'Should I wish a work friend on WhatsApp or in person?',
            a: 'Do both if you can. A quick line in person or on the team chat is friendly, and a private message with a personal touch feels more sincere. Keep it light and respectful, and avoid jokes about age or appearance in a public thread.',
        },
    ],
    related: { wishes: ['best-friend', 'funny', 'whatsapp-status', 'belated'], occasions: ['friendship-day'], tools: ['birthday-countdown'] },
};

export default hub;
