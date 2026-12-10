// Per-trade calculations. A trade is one trading idea with any number of entry and exit
// executions; it is analysed as ONE trade, never as several because of partial closes.
// See docs/FORMULAS.md for every definition used here.
import { fxRate } from './money';
import { classifySession, zonedParts } from './time';
import type { Account, Currency, Execution, Instrument, Settings, Trade } from './types';

export type TradeStatus = 'open' | 'closed' | 'invalid';
export type Outcome = 'win' | 'loss' | 'breakeven';
export type BiasAlignment = 'with' | 'against' | 'neutral' | 'unknown';

export interface ExecutionSummary {
  entryQty: number;
  exitQty: number;
  entryNotional: number; // Σ price × qty over entries
  exitNotional: number;
  avgEntry: number | null; // quantity-weighted
  avgExit: number | null;
  openedAt: string | null; // first entry
  closedAt: string | null; // last exit, only when fully closed
  lastExitAt: string | null;
  status: TradeStatus;
  errors: string[];
}

const QTY_EPS = 1e-9;

export function summarizeExecutions(executions: Execution[]): ExecutionSummary {
  const errors: string[] = [];
  let entryQty = 0,
    exitQty = 0,
    entryNotional = 0,
    exitNotional = 0;
  let openedAt: string | null = null,
    lastExitAt: string | null = null;
  for (const e of executions) {
    if (!(e.price > 0)) errors.push(`Execution price must be greater than 0 (${e.side}).`);
    if (!(e.quantity > 0)) errors.push(`Execution quantity must be greater than 0 (${e.side}).`);
    if (Number.isNaN(Date.parse(e.executedAt))) errors.push(`Invalid execution timestamp (${e.side}).`);
    if (e.side === 'entry') {
      entryQty += e.quantity;
      entryNotional += e.price * e.quantity;
      if (!openedAt || e.executedAt < openedAt) openedAt = e.executedAt;
    } else {
      exitQty += e.quantity;
      exitNotional += e.price * e.quantity;
      if (!lastExitAt || e.executedAt > lastExitAt) lastExitAt = e.executedAt;
    }
  }
  const tol = Math.max(QTY_EPS, entryQty * 1e-9);
  let status: TradeStatus = 'open';
  if (entryQty <= 0) {
    errors.push('Trade has no entry execution.');
    status = 'invalid';
  } else if (exitQty > entryQty + tol) {
    errors.push(`Exit quantity (${exitQty}) exceeds entry quantity (${entryQty}).`);
    status = 'invalid';
  } else if (Math.abs(exitQty - entryQty) <= tol) {
    status = 'closed';
  }
  if (openedAt && lastExitAt && Date.parse(lastExitAt) < Date.parse(openedAt)) {
    errors.push('An exit is timestamped before the first entry.');
    status = 'invalid';
  }
  if (errors.some((e) => e.startsWith('Execution price') || e.startsWith('Execution quantity') || e.startsWith('Invalid execution'))) {
    status = 'invalid';
  }
  return {
    entryQty,
    exitQty,
    entryNotional,
    exitNotional,
    avgEntry: entryQty > 0 ? entryNotional / entryQty : null,
    avgExit: exitQty > 0 ? exitNotional / exitQty : null,
    openedAt,
    closedAt: status === 'closed' ? lastExitAt : null,
    lastExitAt,
    status,
    errors,
  };
}

export interface TradeMetrics {
  id: string;
  trade: Trade;
  accountId: string;
  symbol: string;
  direction: Trade['direction'];
  status: TradeStatus;
  accountCurrency: Currency;
  displayCurrency: Currency;
  exec: ExecutionSummary;
  openedAt: string | null;
  closedAt: string | null;
  // Account-currency values (realized only)
  grossAcct: number | null;
  costsAcct: number;
  netAcct: number | null;
  plannedRiskAcct: number | null;
  actualRiskAcct: number | null;
  grossSource: 'computed' | 'broker' | null;
  // Display-currency values (account values × fxToDisplay)
  fxToDisplay: number | null;
  gross: number | null;
  costs: number;
  net: number | null;
  plannedRisk: number | null;
  actualRisk: number | null;
  /** Realized P&L from partial exits on a still-open trade (display currency). Never mixed into closed stats. */
  openRealized: number | null;
  riskPct: number | null; // planned risk ÷ account balance before entry (filled by annotateRiskPct)
  rMultiple: number | null; // net ÷ planned risk
  plannedRR: number | null;
  achievedRR: number | null; // price-based, before costs
  maeR: number | null;
  mfeR: number | null;
  riskIncreased: boolean; // final stop further away than original
  holdingMinutes: number | null;
  session: string;
  weekday: number;
  hour: number;
  openDateKey: string;
  closeDateKey: string | null;
  outcome: Outcome | null;
  biasAlignment: BiasAlignment;
  errors: string[];
}

export interface MetricsContext {
  instrument: Instrument | undefined;
  account: Account | undefined;
  settings: Settings;
  displayCurrency: Currency;
}

/** Per-unit price distance at risk for one entry, given a stop. Negative means the stop is on the wrong side. */
function riskPerUnit(direction: Trade['direction'], entry: number, stop: number): number {
  return direction === 'long' ? entry - stop : stop - entry;
}

export function computeTradeMetrics(trade: Trade, ctx: MetricsContext): TradeMetrics {
  const { instrument, account, settings, displayCurrency } = ctx;
  const exec = summarizeExecutions(trade.executions);
  const errors = [...exec.errors];
  const sign = trade.direction === 'long' ? 1 : -1;
  const accountCurrency: Currency = account?.currency ?? settings.baseCurrency;
  if (!account) errors.push('Account not found.');
  if (!instrument) errors.push(`No instrument specification for ${trade.symbol}.`);

  const quote = instrument?.quoteCurrency ?? 'USD';
  const cs = instrument?.contractSize ?? 0;
  const quoteToAcct = fxRate(quote, accountCurrency, settings.fxRates);
  if (instrument && quoteToAcct == null) errors.push(`No FX rate configured for ${quote}→${accountCurrency}.`);
  const fxToDisplay = fxRate(accountCurrency, displayCurrency, settings.fxRates);
  if (fxToDisplay == null) errors.push(`No FX rate configured for ${accountCurrency}→${displayCurrency}.`);

  const valid = exec.status !== 'invalid';
  const entries = trade.executions.filter((e) => e.side === 'entry');

  // ---- Realized gross P&L (weighted-average cost basis) ----
  let grossAcct: number | null = null;
  let grossSource: TradeMetrics['grossSource'] = null;
  let realizedPartialAcct: number | null = null;
  if (valid && exec.avgEntry != null) {
    const realizedQuote = sign * (exec.exitNotional - exec.avgEntry * exec.exitQty) * cs;
    const computed = instrument && quoteToAcct != null ? realizedQuote * quoteToAcct : null;
    if (exec.status === 'closed') {
      if (trade.brokerProfit != null && Number.isFinite(trade.brokerProfit)) {
        grossAcct = trade.brokerProfit;
        grossSource = 'broker';
      } else if (computed != null) {
        grossAcct = computed;
        grossSource = 'computed';
      }
    } else if (exec.status === 'open' && exec.exitQty > 0 && computed != null) {
      realizedPartialAcct = computed;
    }
  }

  // ---- Costs: commission, fees and slippage are costs; swap is signed ----
  const costsAcct = Math.abs(trade.commission || 0) + Math.abs(trade.fees || 0) + Math.abs(trade.slippage || 0) - (trade.swap || 0);
  const netAcct = grossAcct != null ? grossAcct - costsAcct : null;

  // ---- Risk (initial planned monetary risk is the R denominator) ----
  let plannedRiskAcct: number | null = null;
  let actualRiskAcct: number | null = null;
  let riskIncreased = false;
  if (valid && instrument && quoteToAcct != null && trade.originalStop != null && entries.length) {
    let planned = 0;
    let wrongSide = false;
    for (const e of entries) {
      const rpu = riskPerUnit(trade.direction, e.price, trade.originalStop);
      if (rpu <= 0) wrongSide = true;
      planned += Math.max(0, rpu) * e.quantity * cs;
    }
    if (wrongSide) errors.push('Original stop loss is on the wrong side of an entry price.');
    if (planned > 0) plannedRiskAcct = planned * quoteToAcct;
    const finalStop = trade.finalStop ?? trade.originalStop;
    let actual = 0;
    for (const e of entries) actual += Math.max(0, riskPerUnit(trade.direction, e.price, finalStop)) * e.quantity * cs;
    actualRiskAcct = actual * quoteToAcct;
    riskIncreased = actual > planned * (1 + 1e-9) + 1e-12;
  }

  const rMultiple = netAcct != null && plannedRiskAcct != null && plannedRiskAcct > 0 ? netAcct / plannedRiskAcct : null;

  // ---- Price-based ratios ----
  let plannedRR: number | null = null,
    achievedRR: number | null = null,
    maeR: number | null = null,
    mfeR: number | null = null;
  const avgEntry = exec.avgEntry;
  const unit = avgEntry != null && trade.originalStop != null ? riskPerUnit(trade.direction, avgEntry, trade.originalStop) : null;
  if (unit != null && unit > 0 && avgEntry != null) {
    if (trade.takeProfit != null) {
      const reward = sign * (trade.takeProfit - avgEntry);
      if (reward > 0) plannedRR = reward / unit;
      else errors.push('Take profit is on the wrong side of the entry price.');
    }
    if (exec.status === 'closed' && exec.avgExit != null) achievedRR = (sign * (exec.avgExit - avgEntry)) / unit;
    if (trade.maePrice != null) maeR = Math.max(0, -sign * (trade.maePrice - avgEntry)) / unit;
    if (trade.mfePrice != null) mfeR = Math.max(0, sign * (trade.mfePrice - avgEntry)) / unit;
  }

  // ---- Timing ----
  const openedAt = exec.openedAt;
  const closedAt = exec.closedAt;
  const holdingMinutes = openedAt && closedAt ? (Date.parse(closedAt) - Date.parse(openedAt)) / 60000 : null;
  const openParts = openedAt ? zonedParts(openedAt, settings.timezone) : null;
  const closeParts = closedAt ? zonedParts(closedAt, settings.timezone) : null;

  // ---- Outcome ----
  let outcome: Outcome | null = null;
  if (exec.status === 'closed' && netAcct != null) {
    if (rMultiple != null) outcome = rMultiple > settings.breakevenR ? 'win' : rMultiple < -settings.breakevenR ? 'loss' : 'breakeven';
    else outcome = netAcct > 0 ? 'win' : netAcct < 0 ? 'loss' : 'breakeven';
  }

  let biasAlignment: BiasAlignment = 'unknown';
  if (trade.htfBias === 'neutral') biasAlignment = 'neutral';
  else if (trade.htfBias === 'bullish') biasAlignment = trade.direction === 'long' ? 'with' : 'against';
  else if (trade.htfBias === 'bearish') biasAlignment = trade.direction === 'short' ? 'with' : 'against';

  const fx = fxToDisplay ?? NaN;
  const toDisp = (x: number | null) => (x == null || fxToDisplay == null ? null : x * fx);

  return {
    id: trade.id,
    trade,
    accountId: trade.accountId,
    symbol: trade.symbol,
    direction: trade.direction,
    status: exec.status,
    accountCurrency,
    displayCurrency,
    exec,
    openedAt,
    closedAt,
    grossAcct,
    costsAcct,
    netAcct,
    plannedRiskAcct,
    actualRiskAcct,
    grossSource,
    fxToDisplay,
    gross: toDisp(grossAcct),
    costs: fxToDisplay == null ? 0 : costsAcct * fx,
    net: toDisp(netAcct),
    plannedRisk: toDisp(plannedRiskAcct),
    actualRisk: toDisp(actualRiskAcct),
    openRealized: toDisp(realizedPartialAcct),
    riskPct: null,
    rMultiple,
    plannedRR,
    achievedRR,
    maeR,
    mfeR,
    riskIncreased,
    holdingMinutes,
    session: openedAt ? classifySession(openedAt, settings.sessions) : '—',
    weekday: openParts?.weekday ?? 0,
    hour: openParts?.hour ?? 0,
    openDateKey: openParts?.dateKey ?? '',
    closeDateKey: closeParts?.dateKey ?? null,
    outcome,
    biasAlignment,
    errors,
  };
}

/** A trade counts in closed-trade statistics only when fully closed with a known net P&L. */
export function isClosedWithPnl(m: TradeMetrics): boolean {
  return m.status === 'closed' && m.net != null && m.closedAt != null;
}
