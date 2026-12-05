/**
 * A starting guess for the year picker: the middle of the person's life so far,
 * so the decade most photos come from is already open. birthdayDate is
 * 'YYYY-MM-DD' (or ''), age the age they turn; with no age, this year.
 */
export function hintYearFor({ birthdayDate, age, now = new Date() } = {}) {
    const thisYear = now.getFullYear();
    const years = Number(age);
    if (!Number.isFinite(years) || years < 1) return thisYear;
    const base = /^\d{4}-/.test(birthdayDate || '') ? Number(birthdayDate.slice(0, 4)) : thisYear;
    return Math.min(thisYear, Math.max(1900, Math.round(base - years / 2)));
}
