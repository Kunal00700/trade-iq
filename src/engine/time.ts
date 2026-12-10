// Timezone and trading-session helpers. Everything is stored in UTC and converted
// to the user's configured IANA timezone only for weekday / hour / calendar-day grouping.
import { OFF_HOURS, type SessionWindow } from './types';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface ZonedParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number; // 0–23
  minute: number;
  weekday: number; // 0 = Monday … 6 = Sunday
  dateKey: string; // YYYY-MM-DD in the zone
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WD: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(iso: string | number | Date, tz: string): ZonedParts {
  const d = iso instanceof Date ? iso : new Date(iso);
  const parts = formatter(tz).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  return {
    year,
    month,
    day,
    hour,
    minute,
    weekday: WD[get('weekday')] ?? 0,
    dateKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

/** Offset of `tz` from UTC at the given instant, in minutes (IST = +330). */
export function tzOffsetMinutes(utcMs: number, tz: string): number {
  const p = formatter(tz).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return Math.round((wall - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/** Convert a wall-clock time in `tz` to a UTC ISO string. Handles DST by re-checking the offset. */
export function zonedToUtcIso(y: number, mo: number, d: number, h: number, mi: number, tz: string, s = 0): string {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = tzOffsetMinutes(guess, tz);
  let ms = guess - off * 60000;
  const off2 = tzOffsetMinutes(ms, tz);
  if (off2 !== off) {
    off = off2;
    ms = guess - off * 60000;
  }
  return new Date(ms).toISOString();
}

/** Value for an <input type="datetime-local"> showing `iso` in `tz`. */
export function toLocalInput(iso: string | null | undefined, tz: string): string {
  if (!iso) return '';
  const p = zonedParts(iso, tz);
  return `${p.dateKey}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** Parse an <input type="datetime-local"> value entered in `tz` into UTC ISO. */
export function fromLocalInput(value: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  return zonedToUtcIso(+m[1], +m[2], +m[3], +m[4], +m[5], tz, m[6] ? +m[6] : 0);
}

/**
 * Assign one session to an instant using UTC windows (first match wins).
 * Windows may wrap midnight (start > end). Anything unmatched is Off-hours.
 */
export function classifySession(iso: string, sessions: SessionWindow[]): string {
  const d = new Date(iso);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  for (const s of sessions) {
    const inside = s.startUtc <= s.endUtc ? h >= s.startUtc && h < s.endUtc : h >= s.startUtc || h < s.endUtc;
    if (inside) return s.name;
  }
  return OFF_HOURS;
}

export function formatDateTime(iso: string | null | undefined, tz: string): string {
  if (!iso) return '—';
  const p = zonedParts(iso, tz);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.month - 1];
  return `${p.day} ${mon} ${p.year}, ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function formatDateKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${d} ${mon} ${y}`;
}

/** Add days to a YYYY-MM-DD key (calendar arithmetic, no timezone involved). */
export function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}
