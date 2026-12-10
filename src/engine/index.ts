import { annotateRiskPct } from './stats';
import { computeTradeMetrics, type TradeMetrics } from './trade';
import type { Currency, Dataset } from './types';

/** Compute metrics for every trade in a dataset, in one display currency, with risk % annotated. */
export function computeMetrics(ds: Dataset, displayCurrency: Currency): TradeMetrics[] {
  const instruments = new Map(ds.instruments.map((i) => [i.symbol, i]));
  const accounts = new Map(ds.accounts.map((a) => [a.id, a]));
  const metrics = ds.trades.map((t) =>
    computeTradeMetrics(t, { instrument: instruments.get(t.symbol), account: accounts.get(t.accountId), settings: ds.settings, displayCurrency }),
  );
  return annotateRiskPct(metrics, ds.accounts, ds.cashFlows);
}

/** Single-account views use that account's currency; mixed views use the base currency. */
export function displayCurrencyFor(ds: Dataset, accountId: string): Currency {
  if (accountId) return ds.accounts.find((a) => a.id === accountId)?.currency ?? ds.settings.baseCurrency;
  const set = new Set(ds.accounts.filter((a) => !a.archived).map((a) => a.currency));
  return set.size === 1 ? [...set][0] : ds.settings.baseCurrency;
}
