import { useMemo } from 'react';
import { applyFilters, hasTradeLevelFilters } from '../engine/filters';
import { computeMetrics, displayCurrencyFor } from '../engine/index';
import { accountSummary, closedSorted, summarize } from '../engine/stats';
import { useApp } from './AppContext';

/** All derived numbers for the current dataset + filters. Recomputed only when inputs change. */
export function useAnalytics() {
  const { ds, filters } = useApp();
  const ccy = displayCurrencyFor(ds, filters.accountId);
  const all = useMemo(() => computeMetrics(ds, ccy), [ds, ccy]);
  const filtered = useMemo(() => applyFilters(all, filters), [all, filters]);
  const closed = useMemo(() => closedSorted(filtered), [filtered]);
  const summary = useMemo(() => summarize(filtered), [filtered]);
  const accounts = useMemo(() => ds.accounts.filter((a) => (filters.accountId ? a.id === filters.accountId : !a.archived)), [ds.accounts, filters.accountId]);
  const account = useMemo(() => accountSummary(accounts, ds.cashFlows, all, ds.settings, ccy), [accounts, ds.cashFlows, all, ds.settings, ccy]);
  const mixedCurrency = !filters.accountId && new Set(accounts.map((a) => a.currency)).size > 1;
  return { ccy, all, filtered, closed, summary, account, accounts, mixedCurrency, tradeFiltered: hasTradeLevelFilters(filters) };
}
