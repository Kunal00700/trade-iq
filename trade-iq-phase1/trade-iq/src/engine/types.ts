// Domain types shared by the statistics engine, data layer and UI.
// All timestamps are ISO-8601 strings in UTC (e.g. 2026-12-09T08:15:00.000Z).

export type Currency = 'USD' | 'INR';
export const CURRENCIES: Currency[] = ['USD', 'INR'];

export type Direction = 'long' | 'short';
export type Bias = 'bullish' | 'bearish' | 'neutral';
export type Emotion = 'calm' | 'fomo' | 'revenge' | 'fear' | 'greedy' | 'bored' | 'confident';
export const EMOTIONS: Emotion[] = ['calm', 'confident', 'fomo', 'revenge', 'fear', 'greedy', 'bored'];
export const EMOTION_LABEL: Record<Emotion, string> = {
  calm: 'Calm',
  confident: 'Confident',
  fomo: 'FOMO',
  revenge: 'Revenge',
  fear: 'Fear',
  greedy: 'Greedy',
  bored: 'Bored',
};

export type ExecSide = 'entry' | 'exit';
export type TradeSource = 'manual' | 'quick' | 'mt5' | 'csv' | 'demo';

export interface Account {
  id: string;
  name: string;
  type: 'personal' | 'prop';
  currency: Currency;
  broker: string;
  startingBalance: number;
  startedAt: string; // when the starting balance applied
  archived: boolean;
}

export interface CashFlow {
  id: string;
  accountId: string;
  type: 'deposit' | 'withdrawal';
  amount: number; // always positive, in the account currency
  occurredAt: string;
  note: string;
}

export interface Instrument {
  id: string;
  symbol: string; // canonical symbol, e.g. XAUUSD
  displayName: string;
  contractSize: number; // units per 1.00 lot — used for P&L
  tickSize: number;
  tickValue: number; // value of one tick per lot, in quote currency
  pipSize: number;
  pipValue: number; // value of one pip per lot, in quote currency
  baseCurrency: string;
  quoteCurrency: string;
  brokerSymbols: string[]; // broker-specific names that map to this instrument
}

export interface Execution {
  id: string;
  side: ExecSide;
  price: number;
  quantity: number; // lots
  executedAt: string;
}

export interface Checklist {
  setupIdentified: boolean;
  htfBiasChecked: boolean;
  entryReasonWritten: boolean;
  stopLossDefined: boolean;
  takeProfitDefined: boolean;
  riskCalculated: boolean;
  dailyLimitChecked: boolean;
  savedAt: string | null; // when the checklist was saved (should be before first entry)
}

export const CHECKLIST_ITEMS: { key: keyof Omit<Checklist, 'savedAt'>; label: string }[] = [
  { key: 'setupIdentified', label: 'Setup identified' },
  { key: 'htfBiasChecked', label: 'HTF bias checked' },
  { key: 'entryReasonWritten', label: 'Entry reason written' },
  { key: 'stopLossDefined', label: 'Stop loss defined' },
  { key: 'takeProfitDefined', label: 'Take profit defined' },
  { key: 'riskCalculated', label: 'Risk calculated' },
  { key: 'dailyLimitChecked', label: 'Daily risk limit checked' },
];

/** A trading idea (parent record). Child executions hold every entry and exit. */
export interface Trade {
  id: string;
  accountId: string;
  symbol: string;
  direction: Direction;
  executions: Execution[];
  originalStop: number | null;
  finalStop: number | null;
  takeProfit: number | null;
  // Costs in account currency. Commission, fees and slippage are costs (positive numbers).
  // Swap is signed as the broker reports it (negative = paid).
  commission: number;
  swap: number;
  fees: number;
  slippage: number;
  /** Gross realized P&L as reported by the broker (account currency). Imported trades only. */
  brokerProfit: number | null;
  maePrice: number | null; // worst price reached while open
  mfePrice: number | null; // best price reached while open
  setup: string;
  timeframe: string;
  htfBias: Bias | null;
  entryReason: string;
  notes: string;
  emotion: Emotion | null;
  confidence: number | null; // 1–5
  followedPlan: boolean | null;
  reflection: string;
  checklist: Checklist | null;
  screenshotBefore: string | null; // storage reference, never image bytes
  screenshotAfter: string | null;
  source: TradeSource;
  externalId: string | null; // broker ticket / position id, for duplicate detection
  needsReview: boolean; // saved via quick-add, details to complete later
  createdAt: string;
  updatedAt: string;
}

export interface SessionWindow {
  name: string;
  startUtc: number; // hours, may be fractional (7.5 = 07:30 UTC)
  endUtc: number; // exclusive; may be < start to wrap past midnight
}

export interface Settings {
  timezone: string; // IANA zone used for weekday / hour / calendar day
  baseCurrency: Currency; // used when a view mixes accounts in different currencies
  fxRates: Record<string, number>; // e.g. { USDINR: 88 } = 1 USD is 88 INR
  breakevenR: number; // |R| at or below this counts as breakeven
  sessions: SessionWindow[];
  setups: string[];
  timeframes: string[];
  edgeMinSample: number; // minimum trades before a group can be called "best"
}

export interface Dataset {
  accounts: Account[];
  cashFlows: CashFlow[];
  instruments: Instrument[];
  trades: Trade[];
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = {
  timezone: 'Asia/Kolkata',
  baseCurrency: 'USD',
  fxRates: { USDINR: 88 },
  breakevenR: 0.05,
  sessions: [
    { name: 'Asia', startUtc: 0, endUtc: 7 },
    { name: 'London', startUtc: 7, endUtc: 12 },
    { name: 'New York', startUtc: 12, endUtc: 21 },
  ],
  setups: ['Liquidity sweep', 'Break & retest', 'Order block', 'Trend pullback', 'Range breakout'],
  timeframes: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'],
  edgeMinSample: 20,
};

export const OFF_HOURS = 'Off-hours';
