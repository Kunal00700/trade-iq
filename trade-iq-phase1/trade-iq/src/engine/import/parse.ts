// Value parsers for imported broker files. Pure and unit-tested.

export type DateFormat = 'YMD' | 'DMY' | 'MDY';

/**
 * Parse a date/time cell into UTC ISO.
 * `utcOffsetHours` is the timezone the file is written in (MT5 reports use broker server time,
 * commonly UTC+2 / UTC+3). ISO strings carrying their own offset ignore it.
 * Numeric values between 20000 and 80000 are treated as Excel serial dates.
 */
export function parseDateTime(raw: string | number | null | undefined, fmt: DateFormat, utcOffsetHours: number): string | null {
  if (raw == null) return null;
  const offMs = utcOffsetHours * 3600000;
  if (typeof raw === 'number' || /^\d{5}(\.\d+)?$/.test(String(raw).trim())) {
    const serial = Number(raw);
    if (serial > 20000 && serial < 80000) {
      const ms = Math.round((serial - 25569) * 86400000) - offMs;
      return new Date(ms).toISOString();
    }
    return null;
  }
  const s = String(raw).trim().replace(/\s+/g, ' ');
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  let y: number, mo: number, d: number;
  let rest = '';
  let m = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T](.*))?$/.exec(s);
  if (m) {
    y = +m[1];
    mo = +m[2];
    d = +m[3];
    rest = m[4] ?? '';
  } else {
    m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:[ T](.*))?$/.exec(s);
    if (!m) return null;
    y = +m[3];
    if (fmt === 'MDY') {
      mo = +m[1];
      d = +m[2];
    } else {
      d = +m[1];
      mo = +m[2];
    }
    rest = m[4] ?? '';
  }
  let h = 0,
    mi = 0,
    sec = 0;
  if (rest) {
    const t = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(AM|PM)?$/i.exec(rest.trim());
    if (!t) return null;
    h = +t[1];
    mi = +t[2];
    sec = t[3] ? +t[3] : 0;
    if (t[4]) {
      const pm = t[4].toUpperCase() === 'PM';
      if (h === 12) h = pm ? 12 : 0;
      else if (pm) h += 12;
    }
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi, sec);
  const check = new Date(ms);
  if (check.getUTCDate() !== d) return null; // e.g. 31 Feb
  return new Date(ms - offMs).toISOString();
}

/** Parse numbers like "1 234.56", "1,234.56", "-12.5", "1,5", "(12.30)". Returns null for blanks or junk. */
export function parseNumber(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = String(raw).trim().replace(/[\s  ]/g, '').replace(/[−–]/g, '-');
  if (!s || s === '-') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$₹€£]/g, '');
  if (s.includes('.') && s.includes(',')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  if (!/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

export function parseDirection(raw: string | null | undefined): 'long' | 'short' | 'skip' | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^(balance|credit|deposit|withdraw|bonus|correction|commission|charge)/.test(s)) return 'skip';
  if (/^(buy|long|b)\b/.test(s) || s === 'b') return 'long';
  if (/^(sell|short|s)\b/.test(s) || s === 's') return 'short';
  return null;
}

/** Make duplicate header names unique: Time, Price, Time → Time, Price, Time (2). */
export function uniqueHeaders(headers: string[]): string[] {
  const count = new Map<string, number>();
  return headers.map((h, i) => {
    const base = String(h ?? '').trim() || `Column ${i + 1}`;
    const n = (count.get(base) ?? 0) + 1;
    count.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

/**
 * Find the header row in a sheet that may have report titles above the table
 * (MT5 reports start with account details, then "Positions", then the header).
 */
export function detectTable(rows: string[][]): { headerIndex: number; headers: string[]; data: string[][] } {
  const norm = (c: unknown) => String(c ?? '').trim().toLowerCase();
  let headerIndex = rows.findIndex((r) => {
    const cells = r.map(norm);
    return cells.includes('symbol') && (cells.includes('volume') || cells.includes('lots') || cells.includes('size') || cells.includes('quantity')) && cells.some((c) => c.includes('price'));
  });
  if (headerIndex === -1) headerIndex = rows.findIndex((r) => r.filter((c) => norm(c)).length >= 3);
  if (headerIndex === -1) return { headerIndex: -1, headers: [], data: [] };
  const headers = uniqueHeaders(rows[headerIndex].map((c) => String(c ?? '')));
  const data: string[][] = [];
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const r = rows[i].map((c) => (c == null ? '' : String(c)));
    const filled = r.filter((c) => c.trim()).length;
    // A blank line or a one-cell section title ("Orders", "Deals") ends the table.
    // Short rows inside the table are KEPT so validation can report them instead of dropping them silently.
    if (filled <= 1) {
      if (data.length) break;
      continue;
    }
    data.push(r);
  }
  return { headerIndex, headers, data };
}
