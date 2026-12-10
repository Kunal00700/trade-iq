import { describe, expect, it } from 'vitest';
import { getDimension, breakdown, meanCI95, confidenceLevel } from '../groups';
import { findEdges, verdictOf } from '../edge';
import { computeMetrics } from '../index';
import { accountSummary, annotateRiskPct, dailyPnl, equityCurve, rHistogram, rolling, streaks, summarize } from '../stats';
import { computeTradeMetrics } from '../trade';
import type { Dataset, Trade } from '../types';
import { inst, rTrade, settings, TEST, usdAccount } from './fixtures';

const m = (t: Trade) => computeTradeMetrics(t, { instrument: inst('TEST'), account: usdAccount, settings, displayCurrency: 'USD' });
const day = (d: number, h = 10) => new Date(Date.UTC(2026, 2, d, h)).toISOString();

describe('summary KPIs', () => {
  // R sequence: +2, −1, −1, +1, 0 (breakeven), +3, −1   (risk 10 per trade, so P&L = 10 × R)
  const rows = [2, -1, -1, 1, 0, 3, -1].map((r, i) => m(rTrade(r, day(i + 2))));
  const s = summarize(rows);

  it('counts wins, losses and breakevens', () => {
    expect(s.trades).toBe(7);
    expect(s.wins).toBe(3);
    expect(s.losses).toBe(3);
    expect(s.breakevens).toBe(1);
  });
  it('win rate excludes breakevens', () => expect(s.winRate).toBeCloseTo(0.5, 9));
  it('net, gross profit / loss and profit factor', () => {
    expect(s.net).toBeCloseTo(30, 9);
    expect(s.grossProfit).toBeCloseTo(60, 9);
    expect(s.grossLoss).toBeCloseTo(-30, 9);
    expect(s.profitFactor).toBeCloseTo(2, 9);
  });
  it('average win / loss, payoff and expectancy', () => {
    expect(s.avgWin).toBeCloseTo(20, 9);
    expect(s.avgLoss).toBeCloseTo(-10, 9);
    expect(s.payoffRatio).toBeCloseTo(2, 9);
    expect(s.expectancy).toBeCloseTo(30 / 7, 9);
    expect(s.avgR).toBeCloseTo(3 / 7, 9);
  });
  it('best and worst trades', () => {
    expect(s.best?.net).toBeCloseTo(30, 9);
    expect(s.worst?.net).toBeCloseTo(-10, 9);
  });
  it('streaks: breakeven ends a streak', () => {
    expect(s.longestLossStreak).toBe(2);
    expect(s.longestWinStreak).toBe(1);
    const st = streaks([1, 1, 1, -1, 1, 1].map((r, i) => m(rTrade(r, day(i + 2)))));
    expect(st.longestWin).toBe(3);
    expect(st.current).toEqual({ type: 'win', length: 2 });
  });
  it('profit factor is ∞ with no losses and null with no trades', () => {
    expect(summarize([m(rTrade(1, day(2)))]).profitFactor).toBe(Infinity);
    expect(summarize([]).profitFactor).toBeNull();
    expect(summarize([]).winRate).toBeNull();
  });
  it('open trades are excluded from closed statistics', () => {
    const open = m({ ...rTrade(1, day(9)), executions: rTrade(1, day(9)).executions.filter((e) => e.side === 'entry') });
    expect(open.status).toBe('open');
    expect(summarize([...rows, open]).trades).toBe(7);
  });
});

describe('equity curve and drawdown', () => {
  it('deposits and withdrawals do not create or hide drawdown', () => {
    const r = equityCurve(1000, [
      { time: '2026-01-01', amount: 100, kind: 'trade' },
      { time: '2026-01-02', amount: -200, kind: 'trade' },
      { time: '2026-01-03', amount: 500, kind: 'cash' },
      { time: '2026-01-04', amount: 300, kind: 'trade' },
      { time: '2026-01-05', amount: -700, kind: 'cash' },
      { time: '2026-01-06', amount: -100, kind: 'trade' },
    ]);
    expect(r.points.map((p) => p.equity)).toEqual([1000, 1100, 900, 1400, 1700, 1000, 900]);
    expect(r.points.map((p) => p.drawdown)).toEqual([0, 0, 200, 200, 0, 0, 100]);
    expect(r.maxDrawdown).toBe(200);
    expect(r.maxDrawdownPct).toBeCloseTo(200 / 1100, 12);
    expect(r.currentDrawdown).toBe(100);
    expect(r.currentDrawdownPct).toBeCloseTo(0.1, 12);
    expect(r.highestEquity).toBe(1700);
    expect(r.points[r.points.length - 1].cumTradingPnl).toBe(100);
  });

  it('account summary: balance, return on contributed capital', () => {
    const ds: Dataset = {
      accounts: [usdAccount],
      cashFlows: [{ id: 'c1', accountId: usdAccount.id, type: 'deposit', amount: 2000, occurredAt: day(5), note: '' }],
      instruments: [TEST],
      trades: [rTrade(5, day(3)), rTrade(-2, day(7))], // +50, −20
      settings,
    };
    const ms = computeMetrics(ds, 'USD');
    const a = accountSummary(ds.accounts, ds.cashFlows, ms, settings, 'USD');
    expect(a.startingBalance).toBe(10000);
    expect(a.deposits).toBe(2000);
    expect(a.realizedNet).toBeCloseTo(30, 9);
    expect(a.currentBalance).toBeCloseTo(12030, 9);
    expect(a.returnPct).toBeCloseTo(30 / 12000, 12);
    expect(a.maxDrawdown).toBeCloseTo(20, 9);
  });

  it('risk % uses the balance just before entry', () => {
    const ds: Dataset = { accounts: [usdAccount], cashFlows: [], instruments: [TEST], trades: [rTrade(100, day(3)), rTrade(1, day(5))], settings };
    // Trade 1 risks 10 on 10,000 = 0.1%; it wins 1,000, so trade 2 risks 10 on 11,000.
    const ms = annotateRiskPct(computeMetrics(ds, 'USD'), ds.accounts, ds.cashFlows);
    const sorted = [...ms].sort((a, b) => ((a.openedAt as string) < (b.openedAt as string) ? -1 : 1));
    expect(sorted[0].riskPct).toBeCloseTo(10 / 10000, 12);
    expect(sorted[1].riskPct).toBeCloseTo(10 / 11000, 12);
  });
});

describe('rolling, daily and histogram', () => {
  const rows = Array.from({ length: 25 }, (_, i) => m(rTrade(i % 2 ? 1 : -1, day(1 + i))));
  it('rolling 20-trade windows start at trade 20', () => {
    const r = rolling(rows, 20);
    expect(r.length).toBe(6);
    expect(r[0].n).toBe(20);
    expect(r[0].winRate).toBeCloseTo(0.5, 9);
    expect(r[0].expectancyR).toBeCloseTo(0, 9);
  });
  it('daily P&L groups by local close day', () => {
    const d = dailyPnl([m(rTrade(1, day(3, 9))), m(rTrade(2, day(3, 15))), m(rTrade(-1, day(4)))]);
    expect(d.get('2026-03-03')?.net).toBeCloseTo(30, 9);
    expect(d.get('2026-03-03')?.trades).toBe(2);
    expect(d.get('2026-03-04')?.losses).toBe(1);
  });
  it('R histogram bins', () => {
    const h = rHistogram([m(rTrade(-1, day(2))), m(rTrade(-0.9, day(3))), m(rTrade(2.2, day(4))), m(rTrade(9, day(5)))]);
    expect(h.find((b) => b.from === -1)?.count).toBe(2);
    expect(h.find((b) => b.from === 2)?.count).toBe(1);
    expect(h[h.length - 1].count).toBe(1);
    expect(h.reduce((a, b) => a + b.count, 0)).toBe(4);
  });
});

describe('breakdowns and edge finder', () => {
  it('confidence levels by sample size', () => {
    expect(confidenceLevel(9)).toBe('insufficient');
    expect(confidenceLevel(29)).toBe('low');
    expect(confidenceLevel(30)).toBe('moderate');
    expect(confidenceLevel(100)).toBe('high');
  });
  it('95% CI of mean R uses Student t', () => {
    const ci = meanCI95([1, 2, 3, 4, 5]);
    // mean 3, sd 1.5811, t(4) 2.776 → half-width 1.963
    expect(ci?.mean).toBe(3);
    expect(ci?.low).toBeCloseTo(3 - 1.963, 3);
    expect(ci?.high).toBeCloseTo(3 + 1.963, 3);
  });
  it('a consistent positive group with 30+ trades is a supported edge; 20 trades is LOW CONFIDENCE', () => {
    const good = Array.from({ length: 40 }, (_, i) => m(rTrade(i % 2 ? 2 : -0.5, day(1 + (i % 28), 1 + Math.floor(i / 28)), { setup: 'A' })));
    const few = Array.from({ length: 20 }, (_, i) => m(rTrade(i % 2 ? 2 : -0.5, day(1 + (i % 28), 20), { setup: 'B' })));
    const groups = breakdown([...good, ...few], getDimension('setup', settings));
    const a = groups.find((g) => g.key === 'A')!;
    const b = groups.find((g) => g.key === 'B')!;
    expect(a.n).toBe(40);
    expect(a.avgR).toBeCloseTo(0.75, 9);
    expect(verdictOf(a)).toBe('edge');
    expect(verdictOf(b)).toBe('low');
    const edges = findEdges([...good, ...few], settings, [usdAccount]);
    const setup = edges.find((e) => e.key === 'setup')!;
    expect(setup.best?.key).toBe('A');
  });
  it('a noisy group with 30+ trades is inconclusive', () => {
    const rows = Array.from({ length: 30 }, (_, i) => m(rTrade([3, -1, -1][i % 3] * (i % 5 === 0 ? 1.5 : 1), day(1 + (i % 28), 2 + Math.floor(i / 28)))));
    const g = breakdown(rows, getDimension('symbol', settings))[0];
    expect(verdictOf(g)).toBe('inconclusive');
  });
});
