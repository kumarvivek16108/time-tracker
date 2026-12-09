import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import type { Block, DayBlock } from './types';

/** The device's IANA time zone, e.g. 'Asia/Kolkata'. */
export const browserTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const allTimeZones = (): string[] => {
  const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  return fn ? fn('timeZone') : ['UTC', browserTz()];
};

/** Today's calendar date ('yyyy-MM-dd') in a time zone. */
export const todayIn = (tz: string, at: Date = new Date()) => formatInTimeZone(at, tz, 'yyyy-MM-dd');

/** Pure calendar arithmetic on 'yyyy-MM-dd' keys (no time zone involved). */
export const addDays = (key: string, n: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** The instant a local wall-clock time happens, e.g. ('2026-12-09','06:30','Asia/Kolkata'). */
export const localInstant = (key: string, hhmm: string, tz: string) => fromZonedTime(`${key}T${hhmm}:00`, tz);

/** [start, end) instants of a local calendar day. Handles 23/25-hour DST days. */
export const dayWindow = (key: string, tz: string): [Date, Date] => [
  localInstant(key, '00:00', tz),
  localInstant(addDays(key, 1), '00:00', tz),
];

export const fmtTime = (d: Date | string, tz: string) => formatInTimeZone(new Date(d), tz, 'HH:mm');
export const dateKeyOf = (d: Date | string, tz: string) => formatInTimeZone(new Date(d), tz, 'yyyy-MM-dd');

/** '9 Dec', 'Wednesday, 9 December' etc. for a date key, independent of the viewer's zone. */
export const fmtDay = (key: string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });

export const minsBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60000;

/** Minutes → '2h 15m'. */
export const dur = (m: number) => {
  m = Math.max(0, Math.round(m));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
};

/** Minutes from local midnight → 'HH:mm' (24:00 allowed). */
export const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;

/** Clip blocks to a day window and express them in minutes from that day's midnight. */
export function clipToDay(blocks: Block[], ws: Date, we: Date): DayBlock[] {
  const out: DayBlock[] = [];
  for (const b of blocks) {
    const s = new Date(b.start_at), e = new Date(b.end_at);
    if (e <= ws || s >= we) continue;
    out.push({ ...b, s: minsBetween(ws, s < ws ? ws : s), e: minsBetween(ws, e > we ? we : e) });
  }
  return out.sort((a, b) => a.s - b.s);
}

export const totalByCat = (bs: DayBlock[]) =>
  bs.reduce<Record<string, number>>((t, b) => {
    const k = b.category_id ?? 'none';
    t[k] = (t[k] || 0) + (b.e - b.s);
    return t;
  }, {});

export const sumMins = (bs: { s: number; e: number }[]) => bs.reduce((n, b) => n + b.e - b.s, 0);

/** Length of the union of intervals (so overlaps aren't double-counted). */
export function unionMins(bs: { s: number; e: number }[]) {
  let n = 0;
  let cur: { s: number; e: number } | null = null;
  for (const b of [...bs].sort((a, c) => a.s - c.s)) {
    if (!cur || b.s > cur.e) {
      if (cur) n += cur.e - cur.s;
      cur = { s: b.s, e: b.e };
    } else cur.e = Math.max(cur.e, b.e);
  }
  if (cur) n += cur.e - cur.s;
  return n;
}
