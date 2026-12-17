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
