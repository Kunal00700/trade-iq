import { describe, expect, it } from 'vitest';
import { autoMap, buildExistingIndex, extractFields, validateRows, type ImportOptions } from '../import/mapping';
import { detectTable, parseDateTime, parseDirection, parseNumber, uniqueHeaders } from '../import/parse';
import { instruments, makeTrade, ex, usdAccount } from './fixtures';

describe('value parsers', () => {
  it('MT5 server time with offset → UTC', () => {
    expect(parseDateTime('2026.03.02 10:23:45', 'YMD', 2)).toBe('2026-03-02T08:23:45.000Z');
    expect(parseDateTime('2026-03-02 10:23', 'YMD', 0)).toBe('2026-03-02T10:23:00.000Z');
  });
  it('day-first and month-first formats', () => {
    expect(parseDateTime('03/04/2026 14:00', 'DMY', 0)).toBe('2026-04-03T14:00:00.000Z');
    expect(parseDateTime('03/04/2026 2:00 PM', 'MDY', 0)).toBe('2026-03-04T14:00:00.000Z');
  });
  it('ISO with its own offset ignores the file offset; Excel serials work', () => {
    expect(parseDateTime('2026-03-02T10:00:00+05:30', 'YMD', 2)).toBe('2026-03-02T04:30:00.000Z');
    expect(parseDateTime(46083.5, 'YMD', 0)).toBe('2026-03-02T12:00:00.000Z');
  });
  it('rejects impossible dates', () => {
    expect(parseDateTime('2026.02.31 10:00', 'YMD', 0)).toBeNull();
    expect(parseDateTime('hello', 'YMD', 0)).toBeNull();
  });
  it('numbers with spaces, commas, brackets and unicode minus', () => {
    expect(parseNumber('1 234.56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('−12.5')).toBe(-12.5);
    expect(parseNumber('(7.00)')).toBe(-7);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });
  it('directions', () => {
    expect(parseDirection('buy')).toBe('long');
    expect(parseDirection('Sell')).toBe('short');
    expect(parseDirection('balance')).toBe('skip');
    expect(parseDirection('hedge')).toBeNull();
  });
  it('unique headers for MT5 duplicate column names', () => {
    expect(uniqueHeaders(['Time', 'Price', 'Time', 'Price'])).toEqual(['Time', 'Price', 'Time (2)', 'Price (2)']);
  });
});

// Shape of an MT5 "History → Report" Positions section, saved as CSV.
const MT5_ROWS = [
  ['Trade History Report'],
  ['Name:', 'Demo'],
  [],
  ['Positions'],
  ['Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P', 'Time', 'Price', 'Commission', 'Swap', 'Profit'],
  ['2026.03.02 10:00:00', '1001', 'XAUUSD.m', 'buy', '0.10', '2 000.00', '1 990.00', '2 020.00', '2026.03.02 11:30:00', '2 010.00', '-0.70', '0.00', '100.00'],
  ['2026.03.02 15:00:00', '1002', 'US30', 'sell', '1.00', '46 500.0', '46 600.0', '', '2026.03.02 16:00:00', '46 450.0', '0.00', '0.00', '50.00'],
  ['2026.03.03 09:00:00', '1003', 'GER40', 'buy', '1.00', '18 000', '17 950', '', '2026.03.03 10:00:00', '18 010', '0', '0', '10'],
  ['2026.03.03 09:00:00', '1004', 'EURUSD', 'buy', '0', '1.1', '', '', '2026.03.03 10:00:00', '1.101', '0', '0', '0'],
  ['2026.03.04 09:00:00', '1005', 'XAUUSD', 'buy', '0.10', '2 000.00', '2 005.00', '', '2026.03.04 10:00:00', '2 008.00', '0', '0', '80'],
  ['2026.03.02 10:00:00', '1001', 'XAUUSD.m', 'buy', '0.10', '2 000.00', '1 990.00', '2 020.00', '2026.03.02 11:30:00', '2 010.00', '-0.70', '0.00', '100.00'],
  [],
  ['Orders'],
  ['Open Time', 'Order', 'Symbol', 'Type', 'Volume', 'Price'],
];

describe('MT5 positions import', () => {
  const table = detectTable(MT5_ROWS);
  const opts: ImportOptions = { preset: 'mt5', dateFormat: 'YMD', utcOffsetHours: 2, accountId: usdAccount.id };

  it('finds the Positions table below the report header and stops at the next section', () => {
    expect(table.headerIndex).toBe(4);
    expect(table.headers[8]).toBe('Time (2)');
    expect(table.data.length).toBe(6);
  });

  it('auto-maps MT5 columns, including the second Time and Price columns', () => {
    const m = autoMap(table.headers);
    expect(m).toMatchObject({ openTime: 0, externalId: 1, symbol: 2, direction: 3, volume: 4, entryPrice: 5, stopLoss: 6, takeProfit: 7, closeTime: 8, exitPrice: 9, commission: 10, swap: 11, profit: 12 });
  });

  it('validates rows: maps broker symbols, rejects bad rows, flags duplicates, handles trailed stops', () => {
    const map = autoMap(table.headers);
    const existing = buildExistingIndex([
      makeTrade({ accountId: usdAccount.id, symbol: 'US30', direction: 'short', executions: [ex('entry', 46500, 1, '2026-03-02T13:00:00.000Z'), ex('exit', 46450, 1, '2026-03-02T14:00:00.000Z')] }),
    ]);
    const rows = validateRows(table.data.map((r) => extractFields(r, map)), opts, instruments, existing);
    const [gold, us30, ger, zeroVol, trailed, repeat] = rows;

    expect(gold.status).toBe('ok');
    expect(gold.trade?.symbol).toBe('XAUUSD');
    expect(gold.trade?.executions[0].executedAt).toBe('2026-03-02T08:00:00.000Z');
    expect(gold.trade?.commission).toBe(0.7);
    expect(gold.trade?.brokerProfit).toBe(100);
    expect(gold.trade?.externalId).toBe('1001');
    expect(gold.include).toBe(true);

    expect(us30.status).toBe('duplicate'); // already in the journal
    expect(us30.include).toBe(false);

    expect(ger.status).toBe('error');
    expect(ger.messages[0]).toMatch(/Unknown symbol "GER40"/);

    expect(zeroVol.status).toBe('error');
    expect(zeroVol.messages.join(' ')).toMatch(/Volume/);

    expect(trailed.status).toBe('warning');
    expect(trailed.trade?.originalStop).toBeNull();
    expect(trailed.trade?.finalStop).toBe(2005);

    expect(repeat.status).toBe('duplicate');
    expect(repeat.messages[0]).toMatch(/Repeated row/);
  });
});

describe('short rows inside a table', () => {
  it('are kept and reported (balance rows become "skipped"), not silently dropped', () => {
    const t = detectTable([
      ['Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'Time', 'Price', 'Profit'],
      ['2026.03.02 10:00:00', '1', 'XAUUSD', 'buy', '0.1', '2000', '2026.03.02 11:00:00', '2010', '100'],
      ['2026.03.02 12:00:00', '2', '', 'balance', '', '', '', '', '500'],
      ['2026.03.02 13:00:00', '3', 'XAUUSD', 'sell', '0.1', '2010', '2026.03.02 14:00:00', '2000', '100'],
      ['Orders'],
    ]);
    expect(t.data.length).toBe(3);
    const rows = validateRows(t.data.map((r) => extractFields(r, autoMap(t.headers))), { preset: 'mt5', dateFormat: 'YMD', utcOffsetHours: 0, accountId: 'a' }, instruments, { externalIds: new Set(), signatures: new Set() });
    expect(rows[0].status).not.toBe('error');
    expect(rows[1].status).toBe('skipped');
    expect(rows[2].trade?.direction).toBe('short');
  });
});
