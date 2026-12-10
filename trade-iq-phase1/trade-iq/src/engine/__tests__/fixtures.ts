import { DEFAULT_INSTRUMENTS } from '../instruments';
import type { Account, Execution, Instrument, Settings, Trade } from '../types';
import { DEFAULT_SETTINGS } from '../types';

export const settings: Settings = { ...DEFAULT_SETTINGS, timezone: 'UTC', fxRates: { USDINR: 88 }, breakevenR: 0.05 };

export const instruments: Instrument[] = DEFAULT_INSTRUMENTS.map((i, n) => ({ ...i, id: `inst-${n}` }));
export const TEST: Instrument = {
  id: 'inst-test',
  symbol: 'TEST',
  displayName: 'Test',
  contractSize: 1,
  tickSize: 0.01,
  tickValue: 0.01,
  pipSize: 1,
  pipValue: 1,
  baseCurrency: 'TST',
  quoteCurrency: 'USD',
  brokerSymbols: [],
};
export const inst = (symbol: string) => [...instruments, TEST].find((i) => i.symbol === symbol)!;

export const usdAccount: Account = { id: 'acc-usd', name: 'USD', type: 'personal', currency: 'USD', broker: '', startingBalance: 10000, startedAt: '2026-01-01T00:00:00.000Z', archived: false };
export const inrAccount: Account = { id: 'acc-inr', name: 'INR', type: 'personal', currency: 'INR', broker: '', startingBalance: 800000, startedAt: '2026-01-01T00:00:00.000Z', archived: false };

let seq = 0;
export function ex(side: 'entry' | 'exit', price: number, quantity: number, executedAt: string): Execution {
  return { id: `ex-${++seq}`, side, price, quantity, executedAt };
}

export function makeTrade(p: Partial<Trade> & Pick<Trade, 'executions'>): Trade {
  return {
    id: p.id ?? `t-${++seq}`,
    accountId: usdAccount.id,
    symbol: 'TEST',
    direction: 'long',
    originalStop: null,
    finalStop: null,
    takeProfit: null,
    commission: 0,
    swap: 0,
    fees: 0,
    slippage: 0,
    brokerProfit: null,
    maePrice: null,
    mfePrice: null,
    setup: '',
    timeframe: '',
    htfBias: null,
    entryReason: '',
    notes: '',
    emotion: null,
    confidence: null,
    followedPlan: null,
    reflection: '',
    checklist: null,
    screenshotBefore: null,
    screenshotAfter: null,
    source: 'manual',
    externalId: null,
    needsReview: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...p,
  };
}

/** A closed TEST trade (contract size 1, long) with a given R: risk 10 per unit. */
export function rTrade(r: number, closeAt: string, extra: Partial<Trade> = {}): Trade {
  const openAt = new Date(Date.parse(closeAt) - 3600000).toISOString();
  return makeTrade({
    originalStop: 90,
    executions: [ex('entry', 100, 1, openAt), ex('exit', 100 + 10 * r, 1, closeAt)],
    ...extra,
  });
}
