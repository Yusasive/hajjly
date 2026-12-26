/** Lagos is UTC+1 all year (no daylight saving). */
const LAGOS_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** The calendar date in Lagos, YYYY-MM-DD. */
export const lagosDate = (at: Date) => new Date(at.getTime() + LAGOS_MS).toISOString().slice(0, 10);
/** 23:59 in Lagos on a calendar date. */
export const endOfLagosDay = (date: string) => new Date(`${date}T23:59:00+01:00`);
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
/** Whole calendar days in Lagos from now until a moment: 0 is today. */
export const lagosDaysUntil = (at: Date, now: Date) => Math.round((Date.parse(lagosDate(at)) - Date.parse(lagosDate(now))) / DAY_MS);
