// Data-quality report: finds records that would make statistics wrong or incomplete.
import { specInconsistency } from './instruments';
import type { TradeMetrics } from './trade';
import type { Dataset } from './types';

export type IssueSeverity = 'error' | 'warning' | 'info';
export type IssueCode =
  | 'duplicate'
  | 'missing_stop'
  | 'invalid_price'
  | 'suspicious_price'
  | 'bad_timestamp'
  | 'future_timestamp'
  | 'quantity_mismatch'
  | 'missing_costs'
  | 'incomplete'
  | 'stale_open'
  | 'spec_mismatch'
  | 'broker_pnl_mismatch'
  | 'wrong_side'
  | 'missing_instrument'
  | 'missing_account'
  | 'checklist_after_entry';

export interface Issue {
  code: IssueCode;
  severity: IssueSeverity;
  message: string;
  tradeId?: string;
  instrumentId?: string;
}

export const ISSUE_TITLES: Record<IssueCode, string> = {
  duplicate: 'Possible duplicate trades',
  missing_stop: 'Missing stop loss (R cannot be calculated)',
  invalid_price: 'Invalid execution prices or quantities',
  suspicious_price: 'Exit price far from entry (possible typo)',
  bad_timestamp: 'Incorrect timestamps',
  future_timestamp: 'Timestamps in the future',
  quantity_mismatch: 'Inconsistent position quantities',
  missing_costs: 'No costs recorded',
  incomplete: 'Incomplete journal entries',
  stale_open: 'Open for more than 30 days',
  spec_mismatch: 'Instrument specification inconsistency',
  broker_pnl_mismatch: 'Broker P&L differs from calculated P&L',
  wrong_side: 'Stop or target on the wrong side of entry',
  missing_instrument: 'Instrument specification missing',
  missing_account: 'Account missing',
  checklist_after_entry: 'Checklist saved after entry',
};

export function dataQuality(ds: Dataset, metrics: TradeMetrics[], now = new Date()): Issue[] {
  const issues: Issue[] = [];
  const nowIso = now.toISOString();
  const instruments = new Map(ds.instruments.map((i) => [i.symbol, i]));

  for (const inst of ds.instruments) {
    const msg = specInconsistency(inst);
    if (msg) issues.push({ code: 'spec_mismatch', severity: 'warning', message: `${inst.symbol}: ${msg}`, instrumentId: inst.id });
  }

  const seen = new Map<string, string>();
  for (const m of metrics) {
    const t = m.trade;
    const id = t.id;
    const ref = `${t.symbol} ${t.direction}`;
    // Duplicates: same account, symbol, direction, open minute, quantity and average entry.
    if (m.openedAt && m.exec.avgEntry != null) {
      const sig = [t.accountId, t.symbol, t.direction, m.openedAt.slice(0, 16), m.exec.entryQty.toFixed(4), m.exec.avgEntry.toPrecision(8)].join('|');
      const prev = seen.get(sig);
      if (prev) issues.push({ code: 'duplicate', severity: 'warning', message: `${ref} at ${m.openedAt.slice(0, 16).replace('T', ' ')} UTC matches another trade.`, tradeId: id });
      else seen.set(sig, id);
    }
    if (!ds.accounts.some((a) => a.id === t.accountId)) issues.push({ code: 'missing_account', severity: 'error', message: `${ref}: account not found.`, tradeId: id });
    if (!instruments.has(t.symbol)) issues.push({ code: 'missing_instrument', severity: 'error', message: `${t.symbol}: add it under Settings → Instruments.`, tradeId: id });
    if (t.originalStop == null) issues.push({ code: 'missing_stop', severity: 'warning', message: `${ref}: no original stop loss.`, tradeId: id });

    for (const e of t.executions) {
      if (!(e.price > 0) || !(e.quantity > 0)) issues.push({ code: 'invalid_price', severity: 'error', message: `${ref}: ${e.side} has price ${e.price}, quantity ${e.quantity}.`, tradeId: id });
      if (Number.isNaN(Date.parse(e.executedAt))) issues.push({ code: 'bad_timestamp', severity: 'error', message: `${ref}: invalid ${e.side} time.`, tradeId: id });
      else if (e.executedAt > nowIso) issues.push({ code: 'future_timestamp', severity: 'error', message: `${ref}: ${e.side} is in the future.`, tradeId: id });
    }
    if (m.exec.avgEntry && m.exec.avgExit && Math.abs(m.exec.avgExit / m.exec.avgEntry - 1) > 0.25) {
      issues.push({ code: 'suspicious_price', severity: 'warning', message: `${ref}: exit ${m.exec.avgExit} is more than 25% from entry ${m.exec.avgEntry.toFixed(5)}.`, tradeId: id });
    }
    if (m.exec.errors.some((e) => e.startsWith('Exit quantity') || e.startsWith('Trade has no entry'))) {
      issues.push({ code: 'quantity_mismatch', severity: 'error', message: `${ref}: ${m.exec.errors.join(' ')}`, tradeId: id });
    }
    if (m.exec.errors.some((e) => e.startsWith('An exit is timestamped'))) {
      issues.push({ code: 'bad_timestamp', severity: 'error', message: `${ref}: an exit is before the first entry.`, tradeId: id });
    }
    if (m.errors.some((e) => e.includes('wrong side'))) issues.push({ code: 'wrong_side', severity: 'error', message: `${ref}: ${m.errors.filter((e) => e.includes('wrong side')).join(' ')}`, tradeId: id });
    if (m.status === 'closed' && !t.commission && !t.fees && !t.swap && !t.slippage) {
      issues.push({ code: 'missing_costs', severity: 'info', message: `${ref}: commission, swap and fees are all zero. Fine for spread-only pricing; otherwise add them.`, tradeId: id });
    }
    if (t.needsReview || !t.setup || !t.emotion || t.followedPlan == null) {
      const missing = [t.needsReview && 'quick-add review', !t.setup && 'setup', !t.emotion && 'emotion', t.followedPlan == null && 'plan adherence'].filter(Boolean).join(', ');
      issues.push({ code: 'incomplete', severity: 'info', message: `${ref}: missing ${missing}.`, tradeId: id });
    }
    if (m.status === 'open' && m.openedAt && now.getTime() - Date.parse(m.openedAt) > 30 * 86400000) {
      issues.push({ code: 'stale_open', severity: 'warning', message: `${ref}: still open since ${m.openedAt.slice(0, 10)} — add the exit or check for a missing record.`, tradeId: id });
    }
    if (t.checklist?.savedAt && m.openedAt && Date.parse(t.checklist.savedAt) > Date.parse(m.openedAt) + 15 * 60000) {
      issues.push({ code: 'checklist_after_entry', severity: 'info', message: `${ref}: pre-trade checklist was saved more than 15 minutes after the entry.`, tradeId: id });
    }
    // Broker-reported vs calculated gross P&L (account currency)
    const inst = instruments.get(t.symbol);
    const acc = ds.accounts.find((a) => a.id === t.accountId);
    if (t.brokerProfit != null && inst && acc && m.status === 'closed' && m.exec.avgEntry != null) {
      const sign = t.direction === 'long' ? 1 : -1;
      const quoteVal = sign * (m.exec.exitNotional - m.exec.entryNotional) * inst.contractSize;
      const rate = inst.quoteCurrency === acc.currency ? 1 : ds.settings.fxRates[inst.quoteCurrency + acc.currency] ?? null;
      if (rate) {
        const calc = quoteVal * rate;
        const diff = Math.abs(calc - t.brokerProfit);
        if (diff > 1 && diff > Math.abs(t.brokerProfit) * 0.05) {
          issues.push({
            code: 'broker_pnl_mismatch',
            severity: 'warning',
            message: `${ref}: broker P&L ${t.brokerProfit.toFixed(2)} vs calculated ${calc.toFixed(2)}. Check the instrument contract size (broker value is used).`,
            tradeId: id,
          });
        }
      }
    }
  }
  return issues;
}
