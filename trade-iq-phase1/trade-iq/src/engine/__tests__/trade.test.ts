import { describe, expect, it } from 'vitest';
import { computeTradeMetrics, summarizeExecutions } from '../trade';
import { ex, inrAccount, inst, makeTrade, settings, usdAccount } from './fixtures';

const ctx = (symbol: string, account = usdAccount, displayCurrency: 'USD' | 'INR' = account.currency) => ({
  instrument: inst(symbol),
  account,
  settings,
  displayCurrency,
});

describe('single-execution trades', () => {
  it('long XAUUSD: gross, costs, net, risk, R, RR, holding time', () => {
    const t = makeTrade({
      symbol: 'XAUUSD',
      direction: 'long',
      originalStop: 1990,
      takeProfit: 2020,
      commission: 7,
      swap: -2,
      executions: [ex('entry', 2000, 1, '2026-03-02T08:00:00.000Z'), ex('exit', 2010, 1, '2026-03-02T09:30:00.000Z')],
    });
    const m = computeTradeMetrics(t, ctx('XAUUSD'));
    expect(m.status).toBe('closed');
    expect(m.gross).toBeCloseTo(1000, 6); // 10 × 1 lot × 100 oz
    expect(m.costs).toBeCloseTo(9, 6); // 7 commission + 2 swap paid
    expect(m.net).toBeCloseTo(991, 6);
    expect(m.plannedRisk).toBeCloseTo(1000, 6);
    expect(m.rMultiple).toBeCloseTo(0.991, 6);
    expect(m.plannedRR).toBeCloseTo(2, 6);
    expect(m.achievedRR).toBeCloseTo(1, 6);
    expect(m.holdingMinutes).toBe(90);
    expect(m.session).toBe('London');
    expect(m.outcome).toBe('win');
  });

  it('short EURUSD: profit when price falls', () => {
    const t = makeTrade({
      symbol: 'EURUSD',
      direction: 'short',
      originalStop: 1.102,
      executions: [ex('entry', 1.1, 0.5, '2026-03-02T13:00:00.000Z'), ex('exit', 1.095, 0.5, '2026-03-02T15:00:00.000Z')],
    });
    const m = computeTradeMetrics(t, ctx('EURUSD'));
    expect(m.gross).toBeCloseTo(250, 6);
    expect(m.plannedRisk).toBeCloseTo(100, 6);
    expect(m.rMultiple).toBeCloseTo(2.5, 6);
    expect(m.session).toBe('New York');
  });

  it('losing trade beyond the stop gives R below −1', () => {
    const t = makeTrade({ originalStop: 90, executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 88, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.net).toBeCloseTo(-12, 6);
    expect(m.rMultiple).toBeCloseTo(-1.2, 6);
    expect(m.outcome).toBe('loss');
  });

  it('breakeven band: |R| ≤ 0.05 is breakeven', () => {
    const t = makeTrade({ originalStop: 90, executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 100.4, 1, '2026-03-02T09:00:00Z')] });
    expect(computeTradeMetrics(t, ctx('TEST')).outcome).toBe('breakeven');
  });

  it('without a stop loss R is undefined and outcome uses the sign of net P&L', () => {
    const t = makeTrade({ executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 101, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.rMultiple).toBeNull();
    expect(m.plannedRisk).toBeNull();
    expect(m.outcome).toBe('win');
  });
});

describe('partial executions and position grouping', () => {
  it('partial closes are one trade with a weighted average exit', () => {
    const t = makeTrade({
      originalStop: 95,
      executions: [
        ex('entry', 100, 2, '2026-03-02T08:00:00Z'),
        ex('exit', 105, 1, '2026-03-02T09:00:00Z'),
        ex('exit', 110, 1, '2026-03-02T10:00:00Z'),
      ],
    });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.exec.avgExit).toBeCloseTo(107.5, 9);
    expect(m.gross).toBeCloseTo(15, 9);
    expect(m.plannedRisk).toBeCloseTo(10, 9);
    expect(m.rMultiple).toBeCloseTo(1.5, 9);
    expect(m.achievedRR).toBeCloseTo(1.5, 9);
    expect(m.closedAt).toBe('2026-03-02T10:00:00Z');
    expect(m.holdingMinutes).toBe(120);
  });

  it('scale-ins: planned risk sums every entry against the original stop', () => {
    const t = makeTrade({
      originalStop: 98,
      executions: [
        ex('entry', 100, 1, '2026-03-02T08:00:00Z'),
        ex('entry', 102, 1, '2026-03-02T08:30:00Z'),
        ex('exit', 106, 2, '2026-03-02T10:00:00Z'),
      ],
    });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.exec.avgEntry).toBeCloseTo(101, 9);
    expect(m.gross).toBeCloseTo(10, 9);
    expect(m.plannedRisk).toBeCloseTo(6, 9); // (100−98) + (102−98)
    expect(m.rMultiple).toBeCloseTo(10 / 6, 9);
  });

  it('partially closed trade stays open; realized partial P&L is kept separate', () => {
    const t = makeTrade({ originalStop: 95, executions: [ex('entry', 100, 2, '2026-03-02T08:00:00Z'), ex('exit', 105, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.status).toBe('open');
    expect(m.net).toBeNull();
    expect(m.openRealized).toBeCloseTo(5, 9);
    expect(m.outcome).toBeNull();
  });

  it('exit quantity above entry quantity is invalid', () => {
    const s = summarizeExecutions([ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 101, 2, '2026-03-02T09:00:00Z')]);
    expect(s.status).toBe('invalid');
    expect(s.errors[0]).toMatch(/exceeds entry/);
  });

  it('exit before entry is invalid', () => {
    const s = summarizeExecutions([ex('entry', 100, 1, '2026-03-02T09:00:00Z'), ex('exit', 101, 1, '2026-03-02T08:00:00Z')]);
    expect(s.status).toBe('invalid');
  });
});

describe('risk', () => {
  it('detects a stop moved further away (risk increased after entry)', () => {
    const t = makeTrade({ originalStop: 95, finalStop: 90, executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 90, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.plannedRisk).toBeCloseTo(5, 9);
    expect(m.actualRisk).toBeCloseTo(10, 9);
    expect(m.riskIncreased).toBe(true);
    expect(m.rMultiple).toBeCloseTo(-2, 9); // R always uses the ORIGINAL planned risk
  });

  it('a stop trailed into profit means zero actual risk, not increased risk', () => {
    const t = makeTrade({ originalStop: 95, finalStop: 103, executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 103, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.actualRisk).toBe(0);
    expect(m.riskIncreased).toBe(false);
  });

  it('stop on the wrong side is reported', () => {
    const t = makeTrade({ originalStop: 105, executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 101, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.errors.join(' ')).toMatch(/wrong side/);
    expect(m.rMultiple).toBeNull();
  });

  it('MAE / MFE in R', () => {
    const t = makeTrade({ originalStop: 90, maePrice: 95, mfePrice: 130, executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 120, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('TEST'));
    expect(m.maeR).toBeCloseTo(0.5, 9);
    expect(m.mfeR).toBeCloseTo(3, 9);
  });
});

describe('currencies', () => {
  it('USD-quoted instrument in an INR account converts at the configured rate', () => {
    const t = makeTrade({
      accountId: inrAccount.id,
      symbol: 'XAUUSD',
      originalStop: 1990,
      commission: 500, // INR
      executions: [ex('entry', 2000, 0.1, '2026-03-02T08:00:00Z'), ex('exit', 2010, 0.1, '2026-03-02T09:00:00Z')],
    });
    const m = computeTradeMetrics(t, ctx('XAUUSD', inrAccount));
    expect(m.grossAcct).toBeCloseTo(100 * 88, 6); // $100 → ₹8,800
    expect(m.netAcct).toBeCloseTo(8800 - 500, 6);
    expect(m.plannedRiskAcct).toBeCloseTo(8800, 6);
    // Consolidated in USD
    const usd = computeTradeMetrics(t, ctx('XAUUSD', inrAccount, 'USD'));
    expect(usd.net).toBeCloseTo((8800 - 500) / 88, 6);
    expect(usd.rMultiple).toBeCloseTo(m.rMultiple as number, 12); // R is currency-independent
  });

  it('broker-reported profit overrides the calculated gross P&L', () => {
    const t = makeTrade({ symbol: 'XAUUSD', brokerProfit: 990, commission: 7, executions: [ex('entry', 2000, 1, '2026-03-02T08:00:00Z'), ex('exit', 2010, 1, '2026-03-02T09:00:00Z')] });
    const m = computeTradeMetrics(t, ctx('XAUUSD'));
    expect(m.grossSource).toBe('broker');
    expect(m.net).toBeCloseTo(983, 6);
  });
});

describe('HTF bias alignment', () => {
  it('classifies with / against / neutral', () => {
    const base = { executions: [ex('entry', 100, 1, '2026-03-02T08:00:00Z'), ex('exit', 101, 1, '2026-03-02T09:00:00Z')] };
    expect(computeTradeMetrics(makeTrade({ ...base, htfBias: 'bullish', direction: 'long' }), ctx('TEST')).biasAlignment).toBe('with');
    expect(computeTradeMetrics(makeTrade({ ...base, htfBias: 'bullish', direction: 'short' }), ctx('TEST')).biasAlignment).toBe('against');
    expect(computeTradeMetrics(makeTrade({ ...base, htfBias: 'neutral' }), ctx('TEST')).biasAlignment).toBe('neutral');
    expect(computeTradeMetrics(makeTrade({ ...base }), ctx('TEST')).biasAlignment).toBe('unknown');
  });
});
