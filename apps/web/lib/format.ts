import { formatMoney, type Money } from '@hajjly/shared';

const TZ = 'Africa/Lagos';

export const money = (m: Money) => formatMoney(m);

/** "Wed 10 Mar 2027" for a YYYY-MM-DD date or full ISO timestamp. */
export function formatDate(value: string): string {
  const d = value.includes('T') ? new Date(value) : new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
}

/** "1 Feb 2027, 23:59" in Lagos time for an ISO timestamp. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
}

export function nights(departure: string, ret: string): number {
  return Math.round((Date.parse(ret) - Date.parse(departure)) / 86_400_000);
}

export const COMMUNITY_LABELS: Record<string, string> = {
  TECH: 'Tech',
  DOCTORS: 'Doctors',
  STUDENTS: 'Students',
  FINANCE: 'Finance',
  CREATIVES: 'Creatives',
  OPEN: 'Open to anyone',
};

export const communityLabel = (tag: string | null) => (tag ? (COMMUNITY_LABELS[tag] ?? tag) : 'Open to anyone');

/** <input type="datetime-local"> value to ISO, and back (browser local time). */
export const localToIso = (v: string) => (v ? new Date(v).toISOString() : undefined);
export function isoToLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "14 to 25 Aug 2027", "23 Oct to 3 Nov 2027". */
export function dateRange(departure: string, ret: string, month: 'short' | 'long' = 'short'): string {
  const parts = (v: string) => {
    const d = new Date(v);
    return {
      day: String(d.getUTCDate()),
      month: new Intl.DateTimeFormat('en-GB', { month, timeZone: 'UTC' }).format(d),
      year: String(d.getUTCFullYear()),
    };
  };
  const a = parts(departure);
  const b = parts(ret);
  const start = a.year !== b.year ? `${a.day} ${a.month} ${a.year}` : a.month !== b.month ? `${a.day} ${a.month}` : a.day;
  return `${start} to ${b.day} ${b.month} ${b.year}`;
}

/** "14 June 2027", or "14 June" without the year, for a YYYY-MM-DD date. */
export const longDate = (date: string, year = true) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(date));

/** "August 2027", or "August" without the year, for a YYYY-MM month. */
export const monthName = (month: string, year = true) => new Intl.DateTimeFormat('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(`${month}-01`));

/** The next `count` calendar months as YYYY-MM filter options. */
export function nextMonths(count: number): { value: string; label: string }[] {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    return { value: d.toISOString().slice(0, 7), label: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d) };
  });
}

/** Short cohort name for headlines: "Tech", "Doctors", "Open". */
export const cohortName = (tag: string | null) => (!tag || tag === 'OPEN' ? 'Open' : communityLabel(tag));

/** Money without empty kobo: "₦3,600,000". */
export const naira = (m: Money) => money(m).replace(/\.00$/, '');

/** "Monday 18 January, 10:20" in Lagos time. */
export const dayAndTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso)).replace(' at ', ', ');

/** "8 April 2027" in Lagos time for an ISO timestamp. */
export const dayOf = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }).format(new Date(iso));

/** "Thursday 15 April" for a YYYY-MM-DD date. */
export const weekday = (date: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date)).replace(',', '');
/** "09:05" in Lagos time. */
export const timeOf = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
