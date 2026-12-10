// Form draft <-> Trade conversion with field-level validation.
import { parseNumber } from '../engine/import/parse';
import { computeTradeMetrics, type TradeMetrics } from '../engine/trade';
import { fromLocalInput, toLocalInput } from '../engine/time';
import type { Bias, Checklist, Dataset, Emotion, ExecSide, Trade } from '../engine/types';
import { newId } from '../data/store';

export interface ExecDraft {
  id: string;
  side: ExecSide;
  price: string;
  quantity: string;
  time: string; // datetime-local in the user's timezone
}

export interface Draft {
  id: string;
  accountId: string;
  symbol: string;
  direction: 'long' | 'short';
  executions: ExecDraft[];
  originalStop: string;
  finalStop: string;
  takeProfit: string;
  commission: string;
  swap: string;
  fees: string;
  slippage: string;
  brokerProfit: string;
  maePrice: string;
  mfePrice: string;
  setup: string;
  timeframe: string;
  htfBias: Bias | '';
  entryReason: string;
  notes: string;
  emotion: Emotion | '';
  confidence: string;
  followedPlan: '' | 'yes' | 'no';
  reflection: string;
  checklistOn: boolean;
  checklist: Checklist;
  screenshotBefore: string | null;
  screenshotAfter: string | null;
  source: Trade['source'];
  externalId: string | null;
  needsReview: boolean;
  createdAt: string;
}

export const EMPTY_CHECKLIST: Checklist = {
  setupIdentified: false,
  htfBiasChecked: false,
  entryReasonWritten: false,
  stopLossDefined: false,
  takeProfitDefined: false,
  riskCalculated: false,
  dailyLimitChecked: false,
  savedAt: null,
};

const str = (n: number | null | undefined) => (n == null ? '' : String(n));

export function nowLocal(tz: string): string {
  return toLocalInput(new Date().toISOString(), tz);
}

export function blankDraft(ds: Dataset, tz: string, accountId?: string, symbol?: string): Draft {
  const t = nowLocal(tz);
  return {
    id: newId(),
    accountId: accountId ?? ds.accounts.find((a) => !a.archived)?.id ?? '',
    symbol: symbol ?? ds.instruments[0]?.symbol ?? '',
    direction: 'long',
    executions: [
      { id: newId(), side: 'entry', price: '', quantity: '', time: t },
      { id: newId(), side: 'exit', price: '', quantity: '', time: t },
    ],
    originalStop: '',
    finalStop: '',
    takeProfit: '',
    commission: '',
    swap: '',
    fees: '',
    slippage: '',
    brokerProfit: '',
    maePrice: '',
    mfePrice: '',
    setup: '',
    timeframe: '',
    htfBias: '',
    entryReason: '',
    notes: '',
    emotion: '',
    confidence: '',
    followedPlan: '',
    reflection: '',
    checklistOn: false,
    checklist: { ...EMPTY_CHECKLIST },
    screenshotBefore: null,
    screenshotAfter: null,
    source: 'manual',
    externalId: null,
    needsReview: false,
    createdAt: new Date().toISOString(),
  };
}

export function tradeToDraft(t: Trade, tz: string, duplicate = false): Draft {
  return {
    id: duplicate ? newId() : t.id,
    accountId: t.accountId,
    symbol: t.symbol,
    direction: t.direction,
    executions: t.executions.map((e) => ({ id: duplicate ? newId() : e.id, side: e.side, price: str(e.price), quantity: str(e.quantity), time: toLocalInput(e.executedAt, tz) })),
    originalStop: str(t.originalStop),
    finalStop: str(t.finalStop),
    takeProfit: str(t.takeProfit),
    commission: t.commission ? str(t.commission) : '',
    swap: t.swap ? str(t.swap) : '',
    fees: t.fees ? str(t.fees) : '',
    slippage: t.slippage ? str(t.slippage) : '',
    brokerProfit: duplicate ? '' : str(t.brokerProfit),
    maePrice: str(t.maePrice),
    mfePrice: str(t.mfePrice),
    setup: t.setup,
    timeframe: t.timeframe,
    htfBias: t.htfBias ?? '',
    entryReason: t.entryReason,
    notes: t.notes,
    emotion: t.emotion ?? '',
    confidence: str(t.confidence),
    followedPlan: t.followedPlan == null ? '' : t.followedPlan ? 'yes' : 'no',
    reflection: duplicate ? '' : t.reflection,
    checklistOn: !!t.checklist,
    checklist: t.checklist ? { ...t.checklist } : { ...EMPTY_CHECKLIST },
    screenshotBefore: duplicate ? null : t.screenshotBefore,
    screenshotAfter: duplicate ? null : t.screenshotAfter,
    source: duplicate ? 'manual' : t.source,
    externalId: duplicate ? null : t.externalId,
    needsReview: duplicate ? false : t.needsReview,
    createdAt: duplicate ? new Date().toISOString() : t.createdAt,
  };
}

export type DraftErrors = Partial<Record<string, string>>;

/** Build a Trade from a draft. Returns field errors; a trade is returned only when there are none. */
export function draftToTrade(d: Draft, tz: string): { trade: Trade | null; errors: DraftErrors } {
  const errors: DraftErrors = {};
  if (!d.accountId) errors.accountId = 'Choose an account.';
  if (!d.symbol) errors.symbol = 'Choose an instrument.';
  const executions = d.executions.map((e, i) => {
    const price = parseNumber(e.price);
    const quantity = parseNumber(e.quantity);
    const at = fromLocalInput(e.time, tz);
    if (price == null || price <= 0) errors[`exec.${i}.price`] = 'Price must be > 0';
    if (quantity == null || quantity <= 0) errors[`exec.${i}.quantity`] = 'Size must be > 0';
    if (!at) errors[`exec.${i}.time`] = 'Invalid time';
    else if (at > new Date(Date.now() + 5 * 60000).toISOString()) errors[`exec.${i}.time`] = 'Time is in the future';
    return { id: e.id || newId(), side: e.side, price: price ?? 0, quantity: quantity ?? 0, executedAt: at ?? '' };
  });
  if (!executions.some((e) => e.side === 'entry')) errors.executions = 'Add at least one entry.';

  const num = (k: keyof Draft, label: string, opts: { positive?: boolean; allowNegative?: boolean } = {}) => {
    const raw = String(d[k] ?? '').trim();
    if (!raw) return null;
    const n = parseNumber(raw);
    if (n == null) {
      errors[k] = `${label} must be a number.`;
      return null;
    }
    if (opts.positive && n <= 0) errors[k] = `${label} must be greater than 0.`;
    if (!opts.allowNegative && !opts.positive && n < 0) errors[k] = `${label} cannot be negative (enter costs as positive numbers).`;
    return n;
  };
  const originalStop = num('originalStop', 'Stop loss', { positive: true });
  const finalStop = num('finalStop', 'Final stop', { positive: true });
  const takeProfit = num('takeProfit', 'Take profit', { positive: true });
  const commission = num('commission', 'Commission') ?? 0;
  const swap = num('swap', 'Swap', { allowNegative: true }) ?? 0;
  const fees = num('fees', 'Fees') ?? 0;
  const slippage = num('slippage', 'Slippage') ?? 0;
  const brokerProfit = num('brokerProfit', 'Broker profit', { allowNegative: true });
  const maePrice = num('maePrice', 'MAE price', { positive: true });
  const mfePrice = num('mfePrice', 'MFE price', { positive: true });
  const confidence = d.confidence ? Number(d.confidence) : null;

  // Directional sanity checks against the weighted entry.
  const entries = executions.filter((e) => e.side === 'entry' && e.price > 0 && e.quantity > 0);
  if (entries.length) {
    const q = entries.reduce((a, e) => a + e.quantity, 0);
    const avg = entries.reduce((a, e) => a + e.price * e.quantity, 0) / q;
    const long = d.direction === 'long';
    if (originalStop != null && (long ? originalStop >= avg : originalStop <= avg)) errors.originalStop = `For a ${d.direction}, the stop must be ${long ? 'below' : 'above'} the entry (${avg}).`;
    if (takeProfit != null && (long ? takeProfit <= avg : takeProfit >= avg)) errors.takeProfit = `For a ${d.direction}, the target must be ${long ? 'above' : 'below'} the entry.`;
    const exits = executions.filter((e) => e.side === 'exit');
    const exitQ = exits.reduce((a, e) => a + e.quantity, 0);
    if (exitQ > q * (1 + 1e-9)) errors.executions = `Exit size (${exitQ}) is more than entry size (${q}).`;
    const firstEntry = entries.map((e) => e.executedAt).sort()[0];
    if (exits.some((e) => e.executedAt && e.executedAt < firstEntry)) errors.executions = 'An exit is earlier than the first entry.';
  }

  if (Object.keys(errors).length) return { trade: null, errors };
  const now = new Date().toISOString();
  const trade: Trade = {
    id: d.id,
    accountId: d.accountId,
    symbol: d.symbol,
    direction: d.direction,
    executions: executions.sort((a, b) => (a.executedAt < b.executedAt ? -1 : a.executedAt > b.executedAt ? 1 : a.side === 'entry' ? -1 : 1)),
    originalStop,
    finalStop: finalStop ?? originalStop,
    takeProfit,
    commission,
    swap,
    fees,
    slippage,
    brokerProfit,
    maePrice,
    mfePrice,
    setup: d.setup.trim(),
    timeframe: d.timeframe,
    htfBias: d.htfBias || null,
    entryReason: d.entryReason.trim(),
    notes: d.notes.trim(),
    emotion: d.emotion || null,
    confidence,
    followedPlan: d.followedPlan === '' ? null : d.followedPlan === 'yes',
    reflection: d.reflection.trim(),
    checklist: d.checklistOn ? { ...d.checklist, savedAt: d.checklist.savedAt ?? now } : null,
    screenshotBefore: d.screenshotBefore,
    screenshotAfter: d.screenshotAfter,
    source: d.source,
    externalId: d.externalId,
    needsReview: d.needsReview,
    createdAt: d.createdAt,
    updatedAt: now,
  };
  return { trade, errors };
}

/** Live preview of calculations while editing (ignores incomplete rows). */
export function previewMetrics(d: Draft, ds: Dataset): TradeMetrics | null {
  const tz = ds.settings.timezone;
  const { trade } = draftToTrade({ ...d, executions: d.executions.filter((e) => e.price && e.quantity) }, tz);
  if (!trade) return null;
  const account = ds.accounts.find((a) => a.id === trade.accountId);
  return computeTradeMetrics(trade, { instrument: ds.instruments.find((i) => i.symbol === trade.symbol), account, settings: ds.settings, displayCurrency: account?.currency ?? ds.settings.baseCurrency });
}
