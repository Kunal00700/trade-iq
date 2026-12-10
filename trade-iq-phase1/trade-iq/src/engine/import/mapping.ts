// Column mapping, normalisation and validation for MT5 / generic CSV imports.
// Nothing is imported silently: every row gets a status and messages, and the user confirms.
import { resolveSymbol } from '../instruments';
import type { Instrument, Trade } from '../types';
import { parseDateTime, parseDirection, parseNumber, type DateFormat } from './parse';

export type ImportField =
  | 'externalId'
  | 'openTime'
  | 'closeTime'
  | 'symbol'
  | 'direction'
  | 'volume'
  | 'entryPrice'
  | 'exitPrice'
  | 'stopLoss'
  | 'takeProfit'
  | 'commission'
  | 'swap'
  | 'fees'
  | 'profit'
  | 'comment';

export const IMPORT_FIELDS: { key: ImportField; label: string; required: boolean }[] = [
  { key: 'openTime', label: 'Open time', required: true },
  { key: 'closeTime', label: 'Close time', required: true },
  { key: 'symbol', label: 'Symbol', required: true },
  { key: 'direction', label: 'Direction (buy/sell)', required: true },
  { key: 'volume', label: 'Volume / lots', required: true },
  { key: 'entryPrice', label: 'Entry price', required: true },
  { key: 'exitPrice', label: 'Exit price', required: true },
  { key: 'stopLoss', label: 'Stop loss', required: false },
  { key: 'takeProfit', label: 'Take profit', required: false },
  { key: 'commission', label: 'Commission', required: false },
  { key: 'swap', label: 'Swap', required: false },
  { key: 'fees', label: 'Fees', required: false },
  { key: 'profit', label: 'Broker profit (gross)', required: false },
  { key: 'externalId', label: 'Ticket / position ID', required: false },
  { key: 'comment', label: 'Comment', required: false },
];

export type Mapping = Partial<Record<ImportField, number>>;
export type ImportPreset = 'mt5' | 'generic';

const SYNONYMS: Record<ImportField, string[]> = {
  externalId: ['position', 'ticket', 'position id', 'order', 'id', 'trade id', 'deal'],
  openTime: ['open time', 'opentime', 'time open', 'entry time', 'open date', 'opened', 'date open', 'time', 'date'],
  closeTime: ['close time', 'closetime', 'time close', 'exit time', 'close date', 'closed', 'date close', 'time (2)'],
  symbol: ['symbol', 'instrument', 'market', 'pair', 'asset'],
  direction: ['type', 'direction', 'side', 'action', 'buy/sell'],
  volume: ['volume', 'lots', 'lot', 'size', 'quantity', 'qty', 'lot size'],
  entryPrice: ['open price', 'entry price', 'price open', 'entry', 'openprice', 'price'],
  exitPrice: ['close price', 'exit price', 'price close', 'exit', 'closeprice', 'price (2)'],
  stopLoss: ['s / l', 's/l', 'sl', 'stop loss', 'stoploss', 'stop'],
  takeProfit: ['t / p', 't/p', 'tp', 'take profit', 'takeprofit', 'target'],
  commission: ['commission', 'commissions', 'comm'],
  swap: ['swap', 'swaps', 'rollover', 'financing'],
  fees: ['fee', 'fees'],
  profit: ['profit', 'p/l', 'pnl', 'p&l', 'gross profit', 'gross p&l'],
  comment: ['comment', 'comments', 'note', 'notes'],
};

/** Guess a mapping from header names. Each column is used at most once. */
export function autoMap(headers: string[]): Mapping {
  const norm = headers.map((h) => h.trim().toLowerCase());
  const used = new Set<number>();
  const map: Mapping = {};
  // Exact matches first, in the order of the synonym lists, then "contains" matches.
  const order: ImportField[] = ['closeTime', 'exitPrice', 'openTime', 'entryPrice', 'symbol', 'direction', 'volume', 'stopLoss', 'takeProfit', 'commission', 'swap', 'fees', 'profit', 'externalId', 'comment'];
  for (const pass of ['exact', 'contains'] as const) {
    for (const f of order) {
      if (map[f] !== undefined) continue;
      for (const syn of SYNONYMS[f]) {
        const i = norm.findIndex((h, idx) => !used.has(idx) && (pass === 'exact' ? h === syn : syn.length > 3 && h.includes(syn)));
        if (i !== -1) {
          map[f] = i;
          used.add(i);
          break;
        }
      }
    }
  }
  return map;
}

export type RowFields = Record<ImportField, string>;

export interface ImportOptions {
  preset: ImportPreset;
  dateFormat: DateFormat;
  utcOffsetHours: number;
  accountId: string;
}

export type RowStatus = 'ok' | 'warning' | 'error' | 'duplicate' | 'skipped';

export interface ParsedRow {
  rowNumber: number; // 1-based line in the data section
  fields: RowFields; // editable raw strings
  status: RowStatus;
  messages: string[];
  include: boolean;
  trade: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> | null;
}

export function extractFields(row: string[], mapping: Mapping): RowFields {
  const out = {} as RowFields;
  for (const { key } of IMPORT_FIELDS) {
    const idx = mapping[key];
    out[key] = idx === undefined ? '' : String(row[idx] ?? '').trim();
  }
  return out;
}

export interface ExistingIndex {
  externalIds: Set<string>; // `${accountId}|${externalId}`
  signatures: Set<string>;
}

export function tradeSignature(accountId: string, symbol: string, direction: string, openIso: string, qty: number, price: number): string {
  return [accountId, symbol, direction, openIso.slice(0, 16), qty.toFixed(4), price.toPrecision(8)].join('|');
}

export function buildExistingIndex(trades: Trade[]): ExistingIndex {
  const externalIds = new Set<string>();
  const signatures = new Set<string>();
  for (const t of trades) {
    if (t.externalId) externalIds.add(`${t.accountId}|${t.externalId}`);
    const entries = t.executions.filter((e) => e.side === 'entry');
    if (!entries.length) continue;
    const qty = entries.reduce((a, e) => a + e.quantity, 0);
    const avg = entries.reduce((a, e) => a + e.price * e.quantity, 0) / qty;
    const open = entries.map((e) => e.executedAt).sort()[0];
    signatures.add(tradeSignature(t.accountId, t.symbol, t.direction, open, qty, avg));
  }
  return { externalIds, signatures };
}

/** Validate one row and build the trade it would create. */
export function normalizeRow(fields: RowFields, opts: ImportOptions, instruments: Instrument[]): Omit<ParsedRow, 'rowNumber' | 'include'> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const dir = parseDirection(fields.direction);
  if (dir === 'skip') return { fields, status: 'skipped', messages: [`Not a trade row (${fields.direction}).`], trade: null };
  if (!dir) errors.push(`Direction "${fields.direction}" is not buy/sell.`);

  const inst = resolveSymbol(fields.symbol, instruments);
  if (!fields.symbol) errors.push('Symbol is empty.');
  else if (!inst) errors.push(`Unknown symbol "${fields.symbol}" — add it to an instrument's broker symbols or edit the row.`);

  const open = parseDateTime(fields.openTime, opts.dateFormat, opts.utcOffsetHours);
  const close = parseDateTime(fields.closeTime, opts.dateFormat, opts.utcOffsetHours);
  if (!open) errors.push(`Open time "${fields.openTime}" could not be read.`);
  if (!close) errors.push(`Close time "${fields.closeTime}" could not be read.`);
  if (open && close && close < open) errors.push('Close time is before open time.');
  if (close && close > new Date(Date.now() + 86400000).toISOString()) errors.push('Close time is in the future — check the date format or server-time offset.');

  const volume = parseNumber(fields.volume);
  const entry = parseNumber(fields.entryPrice);
  const exit = parseNumber(fields.exitPrice);
  if (volume == null || volume <= 0) errors.push(`Volume "${fields.volume}" must be a positive number.`);
  if (entry == null || entry <= 0) errors.push(`Entry price "${fields.entryPrice}" must be a positive number.`);
  if (exit == null || exit <= 0) errors.push(`Exit price "${fields.exitPrice}" must be a positive number.`);

  const optNum = (k: ImportField, label: string) => {
    if (!fields[k]) return null;
    const n = parseNumber(fields[k]);
    if (n == null) warnings.push(`${label} "${fields[k]}" is not a number and was ignored.`);
    return n;
  };
  let sl = optNum('stopLoss', 'Stop loss');
  let tp = optNum('takeProfit', 'Take profit');
  if (sl === 0) sl = null;
  if (tp === 0) tp = null;
  const commission = optNum('commission', 'Commission');
  const swap = optNum('swap', 'Swap');
  const fees = optNum('fees', 'Fees');
  const profit = optNum('profit', 'Profit');

  let originalStop: number | null = sl;
  let finalStop: number | null = sl;
  if (dir && entry != null && sl != null) {
    const lossSide = dir === 'long' ? sl < entry : sl > entry;
    if (!lossSide) {
      // Reports show the LAST stop. A stop beyond entry in profit means it was trailed.
      originalStop = null;
      warnings.push('S/L is on the profit side (trailed stop) — original stop unknown, so R is not calculated until you add it.');
    }
  }
  if (sl == null) warnings.push('No stop loss — R-multiple cannot be calculated until you add the original stop.');
  if (dir && entry != null && tp != null && (dir === 'long' ? tp <= entry : tp >= entry)) {
    warnings.push('T/P is on the wrong side of entry and was ignored.');
    tp = null;
  }

  if (errors.length) return { fields, status: 'error', messages: [...errors, ...warnings], trade: null };

  const trade: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> = {
    accountId: opts.accountId,
    symbol: inst!.symbol,
    direction: dir as 'long' | 'short',
    executions: [
      { id: '', side: 'entry', price: entry!, quantity: volume!, executedAt: open! },
      { id: '', side: 'exit', price: exit!, quantity: volume!, executedAt: close! },
    ],
    originalStop,
    finalStop,
    takeProfit: tp,
    commission: Math.abs(commission ?? 0),
    swap: swap ?? 0,
    fees: Math.abs(fees ?? 0),
    slippage: 0,
    brokerProfit: profit,
    maePrice: null,
    mfePrice: null,
    setup: '',
    timeframe: '',
    htfBias: null,
    entryReason: '',
    notes: fields.comment || '',
    emotion: null,
    confidence: null,
    followedPlan: null,
    reflection: '',
    checklist: null,
    screenshotBefore: null,
    screenshotAfter: null,
    source: opts.preset === 'mt5' ? 'mt5' : 'csv',
    externalId: fields.externalId || null,
    needsReview: true,
  };
  return { fields, status: warnings.length ? 'warning' : 'ok', messages: warnings, trade };
}

/** Validate every row and flag duplicates against existing trades and earlier rows in the same file. */
export function validateRows(allFields: RowFields[], opts: ImportOptions, instruments: Instrument[], existing: ExistingIndex): ParsedRow[] {
  const seenIds = new Set<string>();
  const seenSigs = new Set<string>();
  return allFields.map((fields, i) => {
    const r = normalizeRow(fields, opts, instruments);
    const row: ParsedRow = { ...r, rowNumber: i + 1, include: r.status === 'ok' || r.status === 'warning' };
    if (r.trade) {
      const t = r.trade;
      const sig = tradeSignature(t.accountId, t.symbol, t.direction, t.executions[0].executedAt, t.executions[0].quantity, t.executions[0].price);
      const idKey = t.externalId ? `${t.accountId}|${t.externalId}` : null;
      let dup: string | null = null;
      if (idKey && existing.externalIds.has(idKey)) dup = `Ticket ${t.externalId} is already in this account.`;
      else if (existing.signatures.has(sig)) dup = 'A trade with the same symbol, direction, open time, size and price already exists.';
      else if ((idKey && seenIds.has(idKey)) || seenSigs.has(sig)) dup = 'Repeated row in this file.';
      if (idKey) seenIds.add(idKey);
      seenSigs.add(sig);
      if (dup) {
        row.status = 'duplicate';
        row.messages = [dup, ...row.messages];
        row.include = false;
      }
    }
    return row;
  });
}
