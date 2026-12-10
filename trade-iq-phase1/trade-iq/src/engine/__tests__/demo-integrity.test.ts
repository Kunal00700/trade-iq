import { describe, expect, it } from 'vitest';
import { makeBackup, tradesToCsv, validateBackup } from '../backup';
import { generateDemo } from '../demo';
import { computeMetrics } from '../index';
import { dataQuality } from '../integrity';
import { summarize } from '../stats';

const END = new Date('2026-12-09T12:00:00Z');

describe('demo data', () => {
  const ds = generateDemo(END);
  const ms = computeMetrics(ds, 'USD');

  it('is deterministic for the same seed and end date', () => {
    expect(JSON.stringify(generateDemo(END))).toBe(JSON.stringify(ds));
  });
  it('has ~150 trades across all four instruments and two currencies', () => {
    expect(ds.trades.length).toBe(150);
    expect(new Set(ds.trades.map((t) => t.symbol))).toEqual(new Set(['XAUUSD', 'US30', 'EURUSD', 'BTCUSD']));
    expect(new Set(ds.accounts.map((a) => a.currency))).toEqual(new Set(['USD', 'INR']));
  });
  it('every trade computes without execution errors; two are open', () => {
    expect(ms.filter((m) => m.status === 'invalid')).toEqual([]);
    expect(ms.filter((m) => m.status === 'open').length).toBe(2);
    expect(ms.some((m) => m.trade.executions.filter((e) => e.side === 'exit').length > 1)).toBe(true); // partial closes
    expect(ms.some((m) => m.trade.executions.filter((e) => e.side === 'entry').length > 1)).toBe(true); // scale-ins
    expect(ms.some((m) => m.riskIncreased)).toBe(true); // moved stops
  });
  it('no execution is in the future', () => {
    for (const t of ds.trades) for (const e of t.executions) expect(e.executedAt <= END.toISOString()).toBe(true);
  });
  it('summary is finite', () => {
    const s = summarize(ms);
    expect(s.trades).toBe(148);
    expect(Number.isFinite(s.net)).toBe(true);
  });
  it('data-quality report finds the seeded gaps but no errors', () => {
    const issues = dataQuality(ds, ms, END);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues.filter((i) => i.code === 'missing_stop').length).toBe(2);
    expect(issues.some((i) => i.code === 'incomplete')).toBe(true);
  });
});

describe('backup and export', () => {
  const ds = generateDemo(END);
  it('a backup round-trips through validation', () => {
    const json = JSON.parse(JSON.stringify(makeBackup(ds, END)));
    const r = validateBackup(json);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.trades.length).toBe(150);
  });
  it('rejects broken backups with readable errors', () => {
    const json = JSON.parse(JSON.stringify(makeBackup(ds, END)));
    json.data.trades[0].executions[0].price = -1;
    json.data.trades[1].accountId = 'nope';
    const r = validateBackup(json);
    expect(r.ok).toBe(false);
    expect(validateBackup({ hello: 1 }).ok).toBe(false);
  });
  it('CSV export has one row per trading idea and escapes text', () => {
    const ms = computeMetrics(ds, 'USD');
    ms[0].trade.notes = 'said "wait", then, entered';
    const csv = tradesToCsv(ms, new Map(ds.accounts.map((a) => [a.id, a.name])), 'Asia/Kolkata');
    const lines = csv.split('\r\n');
    expect(lines.length).toBe(151);
    expect(csv).toContain('"said ""wait"", then, entered"');
  });
});
