import { OG_CONTENT_TYPE, OG_SIZE, renderToolOg } from '../toolOg';

export const alt = 'Birthday Countdown on BirthdayGen';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
    return renderToolOg({ title: 'Birthday Countdown', line: 'How many days, hours and minutes until a birthday' });
}
