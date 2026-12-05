import { OG_CONTENT_TYPE, OG_SIZE, renderToolOg } from '../toolOg';

export const alt = 'Age Calculator on BirthdayGen';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
    return renderToolOg({ title: 'Age Calculator', line: 'Exact age, the day you were born and days lived' });
}
