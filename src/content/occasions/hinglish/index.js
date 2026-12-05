/**
 * Every occasion hub in Hinglish, in display order. Placeholders (`stub: true`) stay
 * listed until their content lands. A new hub = its file here plus one import
 * and one array entry. Pure (relative imports only).
 */
import new_year from './new-year.js';
import holi from './holi.js';
import raksha_bandhan from './raksha-bandhan.js';
import diwali from './diwali.js';
import anniversary from './anniversary.js';

const hubs = [
    new_year,
    holi,
    raksha_bandhan,
    diwali,
    anniversary,
];

export default hubs;
