// Trading Edge Finder. A group is only called an "edge" when the evidence supports it:
// at least 30 trades AND the 95% confidence interval of its mean R is entirely above zero.
import { breakdown, getDimension, groupStats, type DimensionKey, type GroupStats } from './groups';
import type { TradeMetrics } from './trade';
import type { Account, Settings } from './types';

export type EdgeVerdict = 'edge' | 'leak' | 'inconclusive' | 'low' | 'insufficient';

export const VERDICT_TEXT: Record<EdgeVerdict, { label: string; detail: string }> = {
  edge: { label: 'Supported edge', detail: '30+ trades and the 95% range of average R is above zero.' },
  leak: { label: 'Supported leak', detail: '30+ trades and the 95% range of average R is below zero.' },
  inconclusive: { label: 'Inconclusive', detail: 'Enough trades, but the result is still within the range random variation could produce.' },
  low: { label: 'LOW CONFIDENCE', detail: 'Fewer than 30 trades — treat as a pattern to watch, not an edge.' },
  insufficient: { label: 'Not enough data', detail: 'Fewer than 10 trades — no conclusion possible.' },
};

export function verdictOf(g: GroupStats): EdgeVerdict {
  if (g.n < 10) return 'insufficient';
  if (g.n < 30) return 'low';
  if (!g.ci || g.rCount < 30) return 'inconclusive';
  if (g.ci.low > 0) return 'edge';
  if (g.ci.high < 0) return 'leak';
  return 'inconclusive';
}

export interface EdgeGroup extends GroupStats {
  verdict: EdgeVerdict;
}

export interface EdgeCategory {
  key: DimensionKey;
  title: string;
  groups: EdgeGroup[];
  best: EdgeGroup | null;
  worst: EdgeGroup | null;
  note: string;
}

export const EDGE_DIMENSIONS: { key: DimensionKey; title: string }[] = [
  { key: 'symbol', title: 'Best instrument' },
  { key: 'session', title: 'Best session' },
  { key: 'timeframe', title: 'Best timeframe' },
  { key: 'setup', title: 'Best setup' },
  { key: 'weekday', title: 'Best weekday' },
  { key: 'hour', title: 'Best trading hour' },
  { key: 'emotion', title: 'Best emotional state' },
  { key: 'confidence', title: 'Best confidence range' },
  { key: 'bias', title: 'With vs against HTF bias' },
  { key: 'holding', title: 'Best holding time' },
];

export function findEdges(metrics: TradeMetrics[], settings: Settings, accounts: Account[]): EdgeCategory[] {
  const min = settings.edgeMinSample;
  return EDGE_DIMENSIONS.map(({ key, title }) => {
    const groups = breakdown(metrics, getDimension(key, settings, accounts)).map((g) => ({ ...g, verdict: verdictOf(g) }));
    const eligible = groups.filter((g) => g.n >= min && g.avgR != null && g.key !== 'Not recorded' && g.key !== 'Bias not recorded' && g.key !== 'Unknown');
    const byR = [...eligible].sort((a, b) => (b.avgR as number) - (a.avgR as number) || b.n - a.n);
    const best = byR[0] ?? null;
    const worst = byR.length > 1 ? byR[byR.length - 1] : null;
    let note: string;
    if (!best) note = `No group has ${min}+ closed trades yet, so no "best" is named.`;
    else if (best.verdict === 'edge') note = `${best.key} shows a statistically supported positive expectancy.`;
    else if ((best.avgR as number) <= 0) note = `No group with ${min}+ trades has positive average R.`;
    else note = `${best.key} leads on average R, but ${VERDICT_TEXT[best.verdict].label.toLowerCase()} — it may be random.`;
    return { key, title, groups, best, worst, note };
  });
}

export function overallEdge(metrics: TradeMetrics[]): EdgeGroup {
  const g = groupStats('All trades', metrics);
  return { ...g, verdict: verdictOf(g) };
}
