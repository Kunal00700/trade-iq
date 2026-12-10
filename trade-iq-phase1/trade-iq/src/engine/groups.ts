// Performance breakdowns by dimension, with sample size and confidence attached to every group.
import { mean, stdev, sum } from './money';
import { closedSorted, maxDrawdownOfSeries } from './stats';
import { WEEKDAYS } from './time';
import type { TradeMetrics } from './trade';
import { EMOTION_LABEL, OFF_HOURS, type Account, type Emotion, type Settings } from './types';

export type ConfidenceLevel = 'insufficient' | 'low' | 'moderate' | 'high';

/** Sample-size label. n < 10 insufficient, < 30 LOW CONFIDENCE, < 100 moderate, otherwise high. */
export function confidenceLevel(n: number): ConfidenceLevel {
  if (n < 10) return 'insufficient';
  if (n < 30) return 'low';
  if (n < 100) return 'moderate';
  return 'high';
}

// Two-sided 95% Student-t critical values for df = 1…30.
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];

/** 95% two-sided t critical value. Above df 30 the next-lower table value is used (slightly conservative). */
export function tCrit95(df: number): number {
  if (df < 1) return Infinity;
  if (df <= 30) return T95[df - 1];
  if (df <= 40) return 2.042;
  if (df <= 60) return 2.021;
  if (df <= 120) return 2.0;
  return 1.98;
}

/** 95% confidence interval for the mean of xs (null when fewer than 2 values). */
export function meanCI95(xs: number[]): { mean: number; low: number; high: number } | null {
  const m = mean(xs);
  const sd = stdev(xs);
  if (m == null || sd == null) return null;
  const half = (tCrit95(xs.length - 1) * sd) / Math.sqrt(xs.length);
  return { mean: m, low: m - half, high: m + half };
}

export interface GroupStats {
  key: string;
  n: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number | null;
  net: number;
  profitFactor: number | null;
  avgR: number | null;
  rCount: number;
  expectancy: number | null; // net per trade (display currency)
  maxDrawdownR: number; // largest fall of the cumulative R curve within this group
  maxDrawdown: number; // same, in money
  ci: { mean: number; low: number; high: number } | null; // 95% CI of mean R
  confidence: ConfidenceLevel;
  consistent: boolean | null; // both chronological halves have positive (or both negative) avg R
  tradeIds: string[];
}

export function groupStats(key: string, rows: TradeMetrics[]): GroupStats {
  const closed = closedSorted(rows);
  const wins = closed.filter((m) => m.outcome === 'win');
  const losses = closed.filter((m) => m.outcome === 'loss');
  const gp = sum(wins.map((m) => m.net as number));
  const gl = sum(losses.map((m) => m.net as number));
  const rs = closed.filter((m) => m.rMultiple != null).map((m) => m.rMultiple as number);
  const nets = closed.map((m) => m.net as number);
  let consistent: boolean | null = null;
  if (rs.length >= 20) {
    const h = Math.floor(rs.length / 2);
    const a = mean(rs.slice(0, h)) as number;
    const b = mean(rs.slice(h)) as number;
    consistent = (a > 0 && b > 0) || (a < 0 && b < 0);
  }
  return {
    key,
    n: closed.length,
    wins: wins.length,
    losses: losses.length,
    breakevens: closed.length - wins.length - losses.length,
    winRate: wins.length + losses.length ? wins.length / (wins.length + losses.length) : null,
    net: sum(nets),
    profitFactor: gl < 0 ? gp / Math.abs(gl) : gp > 0 ? Infinity : null,
    avgR: mean(rs),
    rCount: rs.length,
    expectancy: closed.length ? sum(nets) / closed.length : null,
    maxDrawdownR: maxDrawdownOfSeries(rs),
    maxDrawdown: maxDrawdownOfSeries(nets),
    ci: meanCI95(rs),
    confidence: confidenceLevel(closed.length),
    consistent,
    tradeIds: closed.map((m) => m.id),
  };
}

export type DimensionKey =
  | 'symbol'
  | 'session'
  | 'timeframe'
  | 'setup'
  | 'weekday'
  | 'hour'
  | 'direction'
  | 'bias'
  | 'emotion'
  | 'confidence'
  | 'holding'
  | 'plan'
  | 'account';

export interface Dimension {
  key: DimensionKey;
  label: string;
  get: (m: TradeMetrics) => string;
  order?: string[];
}

export function holdingBucket(minutes: number | null): string {
  if (minutes == null) return 'Unknown';
  if (minutes < 15) return '< 15m';
  if (minutes < 60) return '15m – 1h';
  if (minutes < 240) return '1h – 4h';
  if (minutes < 1440) return '4h – 1d';
  return '1d +';
}

export const BIAS_LABEL = { with: 'With HTF bias', against: 'Against HTF bias', neutral: 'Neutral bias', unknown: 'Bias not recorded' } as const;

export function getDimension(key: DimensionKey, settings: Settings, accounts: Account[] = []): Dimension {
  switch (key) {
    case 'symbol':
      return { key, label: 'Instrument', get: (m) => m.symbol };
    case 'session':
      return { key, label: 'Session', get: (m) => m.session, order: [...settings.sessions.map((s) => s.name), OFF_HOURS] };
    case 'timeframe':
      return { key, label: 'Timeframe', get: (m) => m.trade.timeframe || 'Not recorded', order: [...settings.timeframes, 'Not recorded'] };
    case 'setup':
      return { key, label: 'Setup', get: (m) => m.trade.setup || 'No setup' };
    case 'weekday':
      return { key, label: 'Weekday', get: (m) => WEEKDAYS[m.weekday], order: WEEKDAYS };
    case 'hour':
      return { key, label: 'Hour (local)', get: (m) => `${String(m.hour).padStart(2, '0')}:00`, order: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`) };
    case 'direction':
      return { key, label: 'Direction', get: (m) => (m.direction === 'long' ? 'Long' : 'Short'), order: ['Long', 'Short'] };
    case 'bias':
      return { key, label: 'HTF bias', get: (m) => BIAS_LABEL[m.biasAlignment], order: Object.values(BIAS_LABEL) };
    case 'emotion':
      return {
        key,
        label: 'Emotion',
        get: (m) => (m.trade.emotion ? EMOTION_LABEL[m.trade.emotion as Emotion] : 'Not recorded'),
        order: [...Object.values(EMOTION_LABEL), 'Not recorded'],
      };
    case 'confidence':
      return {
        key,
        label: 'Confidence',
        get: (m) => (m.trade.confidence == null ? 'Not recorded' : m.trade.confidence <= 2 ? 'Low (1–2)' : m.trade.confidence === 3 ? 'Medium (3)' : 'High (4–5)'),
        order: ['Low (1–2)', 'Medium (3)', 'High (4–5)', 'Not recorded'],
      };
    case 'holding':
      return { key, label: 'Holding time', get: (m) => holdingBucket(m.holdingMinutes), order: ['< 15m', '15m – 1h', '1h – 4h', '4h – 1d', '1d +', 'Unknown'] };
    case 'plan':
      return {
        key,
        label: 'Plan adherence',
        get: (m) => (m.trade.followedPlan == null ? 'Not recorded' : m.trade.followedPlan ? 'Followed plan' : 'Broke plan'),
        order: ['Followed plan', 'Broke plan', 'Not recorded'],
      };
    case 'account': {
      const names = new Map(accounts.map((a) => [a.id, a.name]));
      return { key, label: 'Account', get: (m) => names.get(m.accountId) ?? 'Unknown account' };
    }
  }
}

export function breakdown(metrics: TradeMetrics[], dim: Dimension): GroupStats[] {
  const buckets = new Map<string, TradeMetrics[]>();
  for (const m of closedSorted(metrics)) {
    const k = dim.get(m);
    const arr = buckets.get(k);
    if (arr) arr.push(m);
    else buckets.set(k, [m]);
  }
  const groups = [...buckets.entries()].map(([k, rows]) => groupStats(k, rows));
  if (dim.order) {
    const idx = (k: string) => {
      const i = dim.order!.indexOf(k);
      return i === -1 ? 999 : i;
    };
    groups.sort((a, b) => idx(a.key) - idx(b.key) || a.key.localeCompare(b.key));
  } else {
    groups.sort((a, b) => b.net - a.net);
  }
  return groups;
}
