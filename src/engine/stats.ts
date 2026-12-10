// Portfolio-level statistics. Deterministic, pure and covered by unit tests.
// Definitions are documented in docs/FORMULAS.md.
import { fxRate, mean, sum } from './money';
import { isClosedWithPnl, type TradeMetrics } from './trade';
import type { Account, CashFlow, Currency, Settings } from './types';

export function byCloseTime(a: TradeMetrics, b: TradeMetrics): number {
  const ta = a.closedAt ?? a.openedAt ?? '';
  const tb = b.closedAt ?? b.openedAt ?? '';
  return ta < tb ? -1 : ta > tb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function closedSorted(metrics: TradeMetrics[]): TradeMetrics[] {
  return metrics.filter(isClosedWithPnl).sort(byCloseTime);
}

export interface Summary {
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number | null; // wins ÷ (wins + losses)
  grossProfit: number; // Σ net of winning trades
  grossLoss: number; // Σ net of losing trades (≤ 0)
  net: number; // Σ net of all closed trades
  totalCosts: number;
  profitFactor: number | null; // grossProfit ÷ |grossLoss|
  avgWin: number | null;
  avgLoss: number | null; // negative
  payoffRatio: number | null; // avgWin ÷ |avgLoss|
  avgR: number | null;
  rCount: number; // trades with a defined R (needs a stop loss)
  expectancy: number | null; // net ÷ trades
  best: TradeMetrics | null;
  worst: TradeMetrics | null;
  longestWinStreak: number;
  longestLossStreak: number;
}

export function streaks(closed: TradeMetrics[]): { longestWin: number; longestLoss: number; current: { type: 'win' | 'loss' | null; length: number } } {
  let longestWin = 0,
    longestLoss = 0,
    run = 0,
    type: 'win' | 'loss' | null = null;
  for (const m of closed) {
    if (m.outcome === 'win' || m.outcome === 'loss') {
      if (m.outcome === type) run++;
      else {
        type = m.outcome;
        run = 1;
      }
      if (type === 'win') longestWin = Math.max(longestWin, run);
      else longestLoss = Math.max(longestLoss, run);
    } else {
      // A breakeven trade ends both streaks.
      type = null;
      run = 0;
    }
  }
  return { longestWin, longestLoss, current: { type, length: run } };
}

export function summarize(metrics: TradeMetrics[]): Summary {
  const closed = closedSorted(metrics);
  const wins = closed.filter((m) => m.outcome === 'win');
  const losses = closed.filter((m) => m.outcome === 'loss');
  const bes = closed.filter((m) => m.outcome === 'breakeven');
  const nets = closed.map((m) => m.net as number);
  const grossProfit = sum(wins.map((m) => m.net as number));
  const grossLoss = sum(losses.map((m) => m.net as number));
  const rs = closed.filter((m) => m.rMultiple != null).map((m) => m.rMultiple as number);
  const avgWin = mean(wins.map((m) => m.net as number));
  const avgLoss = mean(losses.map((m) => m.net as number));
  let best: TradeMetrics | null = null,
    worst: TradeMetrics | null = null;
  for (const m of closed) {
    if (!best || (m.net as number) > (best.net as number)) best = m;
    if (!worst || (m.net as number) < (worst.net as number)) worst = m;
  }
  const st = streaks(closed);
  const decisive = wins.length + losses.length;
  return {
    trades: closed.length,
    wins: wins.length,
    losses: losses.length,
    breakevens: bes.length,
    winRate: decisive ? wins.length / decisive : null,
    grossProfit,
    grossLoss,
    net: sum(nets),
    totalCosts: sum(closed.map((m) => m.costs)),
    profitFactor: grossLoss < 0 ? grossProfit / Math.abs(grossLoss) : grossProfit > 0 ? Infinity : null,
    avgWin,
    avgLoss,
    payoffRatio: avgWin != null && avgLoss != null && avgLoss < 0 ? avgWin / Math.abs(avgLoss) : null,
    avgR: mean(rs),
    rCount: rs.length,
    expectancy: closed.length ? sum(nets) / closed.length : null,
    best,
    worst,
    longestWinStreak: st.longestWin,
    longestLossStreak: st.longestLoss,
  };
}

// ---------------------------------------------------------------------------
// Equity curve and drawdown
// ---------------------------------------------------------------------------

export interface EquityEvent {
  time: string;
  amount: number;
  kind: 'trade' | 'cash';
  tradeId?: string;
}

export interface EquityPoint {
  idx: number;
  time: string;
  equity: number;
  peak: number;
  drawdown: number; // peak − equity (≥ 0)
  drawdownPct: number; // drawdown ÷ peak
  cumTradingPnl: number;
  kind: 'start' | 'trade' | 'cash';
  tradeId?: string;
}

export interface EquityResult {
  points: EquityPoint[];
  startCapital: number;
  endEquity: number;
  highestEquity: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  currentDrawdown: number;
  currentDrawdownPct: number;
}

/**
 * Builds the equity curve from a starting capital plus trade results and cash flows.
 * Deposits and withdrawals move the running peak by the same amount, so they never
 * create or hide a drawdown — only trading results do.
 */
export function equityCurve(startCapital: number, events: EquityEvent[], startTime = ''): EquityResult {
  const sorted = [...events].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.kind === 'cash' ? -1 : b.kind === 'cash' ? 1 : 0));
  let equity = startCapital;
  let peak = startCapital;
  let cum = 0;
  let maxDD = 0,
    maxDDPct = 0,
    highest = startCapital;
  const points: EquityPoint[] = [
    { idx: 0, time: startTime || sorted[0]?.time || '', equity, peak, drawdown: 0, drawdownPct: 0, cumTradingPnl: 0, kind: 'start' },
  ];
  sorted.forEach((ev, i) => {
    equity += ev.amount;
    if (ev.kind === 'cash') peak += ev.amount;
    else cum += ev.amount;
    if (equity > peak) peak = equity;
    highest = Math.max(highest, equity);
    const dd = Math.max(0, peak - equity);
    const ddPct = peak > 0 ? dd / peak : 0;
    if (dd > maxDD) maxDD = dd;
    if (ddPct > maxDDPct) maxDDPct = ddPct;
    points.push({ idx: i + 1, time: ev.time, equity, peak, drawdown: dd, drawdownPct: ddPct, cumTradingPnl: cum, kind: ev.kind, tradeId: ev.tradeId });
  });
  const last = points[points.length - 1];
  return {
    points,
    startCapital,
    endEquity: equity,
    highestEquity: highest,
    maxDrawdown: maxDD,
    maxDrawdownPct: maxDDPct,
    currentDrawdown: last.drawdown,
    currentDrawdownPct: last.drawdownPct,
  };
}

/** Largest peak-to-trough fall of a running sum that starts at 0 (used for R curves of a group). */
export function maxDrawdownOfSeries(values: number[]): number {
  let cum = 0,
    peak = 0,
    maxDD = 0;
  for (const v of values) {
    cum += v;
    if (cum > peak) peak = cum;
    maxDD = Math.max(maxDD, peak - cum);
  }
  return maxDD;
}

export interface AccountSummary {
  currency: Currency;
  startingBalance: number;
  deposits: number;
  withdrawals: number;
  realizedNet: number; // closed trades only
  currentBalance: number;
  currentEquity: number; // = balance: no live price feed, so open-trade P&L is not included
  highestEquity: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  currentDrawdown: number;
  currentDrawdownPct: number;
  returnPct: number | null; // realizedNet ÷ (starting balance + deposits)
  openTrades: number;
  openRealizedPartials: number; // realized partial exits on open trades (not yet in balance)
  curve: EquityResult;
}

export function accountSummary(
  accounts: Account[],
  cashFlows: CashFlow[],
  metrics: TradeMetrics[],
  settings: Settings,
  displayCurrency: Currency,
): AccountSummary {
  const ids = new Set(accounts.map((a) => a.id));
  const rate = (c: Currency) => fxRate(c, displayCurrency, settings.fxRates) ?? NaN;
  const ccyOf = new Map(accounts.map((a) => [a.id, a.currency]));
  const startingBalance = sum(accounts.map((a) => a.startingBalance * rate(a.currency)));
  const flows = cashFlows.filter((c) => ids.has(c.accountId));
  const flowAmt = (c: CashFlow) => (c.type === 'deposit' ? 1 : -1) * c.amount * rate(ccyOf.get(c.accountId) as Currency);
  const deposits = sum(flows.filter((c) => c.type === 'deposit').map(flowAmt));
  const withdrawals = -sum(flows.filter((c) => c.type === 'withdrawal').map(flowAmt));
  const mine = metrics.filter((m) => ids.has(m.accountId));
  const closed = closedSorted(mine);
  const events: EquityEvent[] = [
    ...flows.map((c) => ({ time: c.occurredAt, amount: flowAmt(c), kind: 'cash' as const })),
    ...closed.map((m) => ({ time: m.closedAt as string, amount: m.net as number, kind: 'trade' as const, tradeId: m.id })),
  ];
  const startTime = accounts.map((a) => a.startedAt).sort()[0] ?? '';
  const curve = equityCurve(startingBalance, events, startTime);
  const realizedNet = sum(closed.map((m) => m.net as number));
  const open = mine.filter((m) => m.status === 'open');
  const contributed = startingBalance + deposits;
  return {
    currency: displayCurrency,
    startingBalance,
    deposits,
    withdrawals,
    realizedNet,
    currentBalance: curve.endEquity,
    currentEquity: curve.endEquity,
    highestEquity: curve.highestEquity,
    maxDrawdown: curve.maxDrawdown,
    maxDrawdownPct: curve.maxDrawdownPct,
    currentDrawdown: curve.currentDrawdown,
    currentDrawdownPct: curve.currentDrawdownPct,
    returnPct: contributed > 0 ? realizedNet / contributed : null,
    openTrades: open.length,
    openRealizedPartials: sum(open.map((m) => m.openRealized ?? 0)),
    curve,
  };
}

/**
 * Risk % of each trade = initial planned risk ÷ account balance just before the first entry.
 * Balance = starting balance + cash flows before entry + net P&L of trades closed before entry
 * (all in account currency). Mutates and returns the metrics.
 */
export function annotateRiskPct(metrics: TradeMetrics[], accounts: Account[], cashFlows: CashFlow[]): TradeMetrics[] {
  for (const acc of accounts) {
    const mine = metrics.filter((m) => m.accountId === acc.id);
    const events: { time: string; amount: number }[] = [
      ...cashFlows.filter((c) => c.accountId === acc.id).map((c) => ({ time: c.occurredAt, amount: (c.type === 'deposit' ? 1 : -1) * c.amount })),
      ...mine.filter((m) => m.status === 'closed' && m.netAcct != null).map((m) => ({ time: m.closedAt as string, amount: m.netAcct as number })),
    ].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    const byOpen = mine.filter((m) => m.openedAt).sort((a, b) => ((a.openedAt as string) < (b.openedAt as string) ? -1 : 1));
    let balance = acc.startingBalance;
    let i = 0;
    for (const m of byOpen) {
      while (i < events.length && events[i].time < (m.openedAt as string)) balance += events[i++].amount;
      m.riskPct = m.plannedRiskAcct != null && balance > 0 ? m.plannedRiskAcct / balance : null;
    }
  }
  return metrics;
}

// ---------------------------------------------------------------------------
// Rolling windows, daily P&L and distributions
// ---------------------------------------------------------------------------

export interface RollingPoint {
  n: number; // trade number (1-based) at the end of the window
  time: string;
  winRate: number | null;
  expectancyR: number | null;
  expectancy: number;
}

export function rolling(closed: TradeMetrics[], window = 20): RollingPoint[] {
  const out: RollingPoint[] = [];
  for (let end = window; end <= closed.length; end++) {
    const w = closed.slice(end - window, end);
    const wins = w.filter((m) => m.outcome === 'win').length;
    const losses = w.filter((m) => m.outcome === 'loss').length;
    const rs = w.filter((m) => m.rMultiple != null).map((m) => m.rMultiple as number);
    out.push({
      n: end,
      time: w[w.length - 1].closedAt as string,
      winRate: wins + losses ? wins / (wins + losses) : null,
      expectancyR: mean(rs),
      expectancy: sum(w.map((m) => m.net as number)) / w.length,
    });
  }
  return out;
}

export interface DayStat {
  dateKey: string;
  net: number;
  trades: number;
  wins: number;
  losses: number;
  tradeIds: string[];
}

/** Realized P&L grouped by the local calendar day the trade CLOSED. */
export function dailyPnl(closed: TradeMetrics[]): Map<string, DayStat> {
  const map = new Map<string, DayStat>();
  for (const m of closed) {
    const k = m.closeDateKey as string;
    let d = map.get(k);
    if (!d) {
      d = { dateKey: k, net: 0, trades: 0, wins: 0, losses: 0, tradeIds: [] };
      map.set(k, d);
    }
    d.net += m.net as number;
    d.trades++;
    if (m.outcome === 'win') d.wins++;
    if (m.outcome === 'loss') d.losses++;
    d.tradeIds.push(m.id);
  }
  return map;
}

export interface HistogramBin {
  label: string;
  from: number;
  to: number;
  count: number;
  mid: number;
}

/** R-multiple histogram with 0.5R bins between −3R and +5R plus open-ended tails. */
export function rHistogram(closed: TradeMetrics[], lo = -3, hi = 5, width = 0.5): HistogramBin[] {
  const bins: HistogramBin[] = [{ label: `<${lo}R`, from: -Infinity, to: lo, count: 0, mid: lo - width / 2 }];
  for (let x = lo; x < hi - 1e-9; x += width) {
    const a = Math.round(x * 100) / 100;
    const b = Math.round((x + width) * 100) / 100;
    bins.push({ label: `${a}R`, from: a, to: b, count: 0, mid: (a + b) / 2 });
  }
  bins.push({ label: `≥${hi}R`, from: hi, to: Infinity, count: 0, mid: hi + width / 2 });
  for (const m of closed) {
    if (m.rMultiple == null) continue;
    const r = m.rMultiple;
    const bin = bins.find((b) => r >= b.from && r < b.to);
    if (bin) bin.count++;
  }
  return bins;
}
