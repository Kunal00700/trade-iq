// Currency conversion and number formatting. Pure functions.

/**
 * Rate to multiply an amount in `from` by to get `to`.
 * rates holds pairs like { USDINR: 88 } meaning 1 USD = 88 INR. Inverse pairs are derived.
 * Returns null when no rate is configured.
 */
export function fxRate(from: string, to: string, rates: Record<string, number>): number | null {
  if (from === to) return 1;
  const direct = rates[from + to];
  if (direct && direct > 0) return direct;
  const inverse = rates[to + from];
  if (inverse && inverse > 0) return 1 / inverse;
  return null;
}

export function round(x: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round((x + Math.sign(x) * Number.EPSILON) * f) / f;
}

export function sum(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}

export function mean(xs: number[]): number | null {
  return xs.length ? sum(xs) / xs.length : null;
}

/** Sample standard deviation (n − 1). */
export function stdev(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = sum(xs) / xs.length;
  let v = 0;
  for (const x of xs) v += (x - m) ** 2;
  return Math.sqrt(v / (xs.length - 1));
}

const moneyFmt = new Map<string, Intl.NumberFormat>();
export function formatMoney(x: number | null | undefined, ccy: string, opts: { compact?: boolean; sign?: boolean } = {}): string {
  if (x == null || !Number.isFinite(x)) return '—';
  const key = `${ccy}|${opts.compact ? 1 : 0}`;
  let f = moneyFmt.get(key);
  if (!f) {
    f = new Intl.NumberFormat(ccy === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: ccy,
      maximumFractionDigits: opts.compact ? 1 : 2,
      minimumFractionDigits: opts.compact ? 0 : 2,
      notation: opts.compact ? 'compact' : 'standard',
    });
    moneyFmt.set(key, f);
  }
  const s = f.format(Math.abs(x));
  if (x < 0) return '−' + s;
  if (opts.sign && x > 0) return '+' + s;
  return s;
}

export function formatNum(x: number | null | undefined, dp = 2, opts: { sign?: boolean } = {}): string {
  if (x == null || Number.isNaN(x)) return '—';
  if (x === Infinity) return '∞';
  if (x === -Infinity) return '−∞';
  const s = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  if (x < 0 && Number(s.replace(/,/g, '')) !== 0) return '−' + s;
  if (opts.sign && x > 0) return '+' + s;
  return s;
}

export function formatPct(x: number | null | undefined, dp = 1, opts: { sign?: boolean } = {}): string {
  if (x == null || !Number.isFinite(x)) return '—';
  return formatNum(x * 100, dp, opts) + '%';
}

export function formatR(x: number | null | undefined, dp = 2): string {
  if (x == null || !Number.isFinite(x)) return '—';
  return formatNum(x, dp, { sign: true }) + 'R';
}

export function formatPrice(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return '—';
  const abs = Math.abs(x);
  const dp = abs < 10 ? 5 : abs < 1000 ? 3 : 2;
  return x.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dp });
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = minutes / 60;
  if (h < 24) return `${Math.floor(h)}h ${Math.round(minutes % 60)}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${Math.round(h % 24)}h`;
}
