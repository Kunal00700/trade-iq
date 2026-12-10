import type { TradeMetrics } from './trade';

/** Dashboard / analytics filters. Empty string means "all". Dates are local YYYY-MM-DD, inclusive. */
export interface Filters {
  from: string;
  to: string;
  accountId: string;
  symbol: string;
  setup: string;
  session: string;
  direction: '' | 'long' | 'short';
  timeframe: string;
}

export const EMPTY_FILTERS: Filters = { from: '', to: '', accountId: '', symbol: '', setup: '', session: '', direction: '', timeframe: '' };

export function activeFilterCount(f: Filters): number {
  return Object.values(f).filter((v) => v !== '').length;
}

/** Closed trades are dated by their close day; open trades by their open day. */
export function tradeDateKey(m: TradeMetrics): string {
  return m.closeDateKey ?? m.openDateKey;
}

export function applyFilters(metrics: TradeMetrics[], f: Filters): TradeMetrics[] {
  return metrics.filter((m) => {
    const k = tradeDateKey(m);
    if (f.from && (!k || k < f.from)) return false;
    if (f.to && (!k || k > f.to)) return false;
    if (f.accountId && m.accountId !== f.accountId) return false;
    if (f.symbol && m.symbol !== f.symbol) return false;
    if (f.setup && (m.trade.setup || 'No setup') !== f.setup) return false;
    if (f.session && m.session !== f.session) return false;
    if (f.direction && m.direction !== f.direction) return false;
    if (f.timeframe && (m.trade.timeframe || 'Not recorded') !== f.timeframe) return false;
    return true;
  });
}

/** Only account and date filters apply to balances; the rest are trade-level filters. */
export function hasTradeLevelFilters(f: Filters): boolean {
  return !!(f.symbol || f.setup || f.session || f.direction || f.timeframe);
}
