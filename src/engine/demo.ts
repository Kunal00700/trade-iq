// Deterministic demo data: ~150 realistic trades across XAUUSD, US30, EURUSD and BTC in a USD
// and an INR account. The same seed and end date always produce the same dataset.
// Patterns are deliberately mixed (a real London-gold edge, a US30 leak, costly revenge trades,
// partial closes, scale-ins, moved stops, missing data) so every screen has something to show.
import { DEFAULT_INSTRUMENTS } from './instruments';
import type { Account, Bias, CashFlow, Checklist, Dataset, Emotion, Execution, Instrument, Trade } from './types';
import { DEFAULT_SETTINGS } from './types';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateDemo(endDate: Date = new Date(), seed = 20261209, tradeCount = 150): Dataset {
  const rnd = mulberry32(seed);
  const U = (a: number, b: number) => a + (b - a) * rnd();
  const chance = (p: number) => rnd() < p;
  const pick = <T,>(items: [T, number][]): T => {
    const total = items.reduce((s, [, w]) => s + w, 0);
    let r = rnd() * total;
    for (const [v, w] of items) {
      if ((r -= w) <= 0) return v;
    }
    return items[items.length - 1][0];
  };
  const uuid = () => {
    const h = Array.from({ length: 32 }, () => Math.floor(rnd() * 16).toString(16));
    h[12] = '4';
    h[16] = '89ab'[Math.floor(rnd() * 4)];
    const s = h.join('');
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  };

  const FX = 88;
  const DAY = 86400000;
  const endUtc = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());
  const SPAN = 155;
  const startUtc = endUtc - SPAN * DAY;
  const iso = (ms: number) => new Date(ms).toISOString();

  const instruments: Instrument[] = DEFAULT_INSTRUMENTS.map((i) => ({ ...i, id: uuid() }));
  const spec = new Map(instruments.map((i) => [i.symbol, i]));

  const usd: Account = { id: uuid(), name: 'Personal — USD (MT5)', type: 'personal', currency: 'USD', broker: 'Demo Broker', startingBalance: 10000, startedAt: iso(startUtc - DAY), archived: false };
  const inr: Account = { id: uuid(), name: 'Personal — INR', type: 'personal', currency: 'INR', broker: 'Demo Broker India', startingBalance: 800000, startedAt: iso(startUtc - DAY), archived: false };
  const cashFlows: CashFlow[] = [
    { id: uuid(), accountId: usd.id, type: 'deposit', amount: 2000, occurredAt: iso(startUtc + 55 * DAY + 3600000), note: 'Monthly top-up' },
    { id: uuid(), accountId: usd.id, type: 'withdrawal', amount: 1000, occurredAt: iso(startUtc + 125 * DAY + 3600000), note: 'Profit withdrawal' },
    { id: uuid(), accountId: inr.id, type: 'deposit', amount: 100000, occurredAt: iso(startUtc + 85 * DAY + 3600000), note: 'Added capital' },
  ];

  // Daily price levels (random walk) per instrument.
  const base: Record<string, [number, number]> = { XAUUSD: [3950, 0.008], US30: [46500, 0.007], EURUSD: [1.165, 0.0035], BTCUSD: [98000, 0.025] };
  const level: Record<string, number[]> = {};
  for (const [sym, [p0, vol]] of Object.entries(base)) {
    const arr = [p0];
    for (let d = 1; d <= SPAN + 1; d++) arr.push(arr[d - 1] * (1 + U(-vol, vol)));
    level[sym] = arr;
  }
  const dp: Record<string, number> = { XAUUSD: 2, US30: 1, EURUSD: 5, BTCUSD: 2 };
  const rp = (sym: string, x: number) => Number(x.toFixed(dp[sym]));

  // Trade slots per day (weekdays; BTC may also trade at weekends).
  const days: number[] = [];
  for (let d = 0; d < SPAN; d++) {
    const wd = new Date(startUtc + d * DAY).getUTCDay();
    const n = wd === 0 || wd === 6 ? (chance(0.15) ? 1 : 0) : pick<number>([[0, 16], [1, 40], [2, 30], [3, 14]]);
    for (let k = 0; k < n; k++) days.push(d);
  }
  while (days.length > tradeCount - 2) days.splice(Math.floor(rnd() * days.length), 1);
  while (days.length < tradeCount - 2) days.push(Math.floor(U(0, SPAN)));
  days.sort((a, b) => a - b);

  const setups = DEFAULT_SETTINGS.setups;
  const trades: Trade[] = [];
  let lastClose = 0;
  let lastWasLoss = false;
  let lastDay = -1;
  let usdBal = usd.startingBalance;
  let inrBal = inr.startingBalance;

  const sessionHours: Record<string, [number, number]> = { Asia: [0.5, 6.5], London: [7.1, 11.8], 'New York': [12.5, 19.5] };

  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const weekend = [0, 6].includes(new Date(startUtc + d * DAY).getUTCDay());
    const revenge = d === lastDay && lastWasLoss && chance(0.7);
    const symbol = weekend ? 'BTCUSD' : pick<string>([['XAUUSD', 40], ['US30', 20], ['EURUSD', 20], ['BTCUSD', 20]]);
    const session =
      symbol === 'XAUUSD' ? pick<string>([['London', 45], ['New York', 40], ['Asia', 15]])
      : symbol === 'US30' ? pick<string>([['New York', 80], ['London', 20]])
      : symbol === 'EURUSD' ? pick<string>([['London', 60], ['New York', 30], ['Asia', 10]])
      : pick<string>([['Asia', 30], ['London', 30], ['New York', 40]]);
    const [h0, h1] = sessionHours[session];
    let openMs = startUtc + d * DAY + Math.round(U(h0, h1) * 3600000);
    if (revenge) openMs = lastClose + Math.round(U(4, 25) * 60000);
    else if (d === lastDay && openMs <= lastClose) openMs = lastClose + Math.round(U(40, 180) * 60000);
    openMs = Math.floor(openMs / 60000) * 60000;

    const emotion: Emotion = revenge ? 'revenge' : pick<Emotion>([['calm', 42], ['confident', 20], ['fomo', 13], ['fear', 9], ['greedy', 7], ['bored', 9]]);
    const htfBias: Bias = pick<Bias>([['bullish', 45], ['bearish', 40], ['neutral', 15]]);
    const withBiasP = revenge ? 0.45 : emotion === 'fomo' || emotion === 'bored' ? 0.55 : 0.78;
    const direction: 'long' | 'short' = htfBias === 'neutral' ? (chance(0.5) ? 'long' : 'short') : chance(withBiasP) === (htfBias === 'bullish') ? 'long' : 'short';
    const aligned = htfBias === 'neutral' ? 0 : (htfBias === 'bullish') === (direction === 'long') ? 1 : -1;
    const setup = pick<string>(setups.map((s, k) => [s, [24, 22, 20, 20, 14][k]] as [string, number]));
    const timeframe = pick<string>([['M5', 35], ['M15', 45], ['H1', 20]]);

    // Probability of a winner, shaped by real-looking behavioural effects.
    let p = 0.42;
    if (symbol === 'XAUUSD' && session === 'London') p += 0.14;
    if (symbol === 'XAUUSD' && session === 'New York') p += 0.04;
    if (symbol === 'US30') p -= 0.1;
    if (symbol === 'BTCUSD' && session === 'Asia') p -= 0.06;
    p += aligned === 1 ? 0.06 : aligned === -1 ? -0.12 : 0;
    p += ({ calm: 0.05, confident: 0.03, fomo: -0.12, revenge: -0.18, fear: -0.03, greedy: -0.05, bored: -0.08 } as Record<Emotion, number>)[emotion];
    if (setup === 'Liquidity sweep') p += 0.05;
    if (setup === 'Range breakout') p -= 0.06;
    p = Math.min(0.75, Math.max(0.12, p));

    const slDist = { XAUUSD: U(4, 12), US30: U(40, 140), EURUSD: U(0.0008, 0.0022), BTCUSD: U(350, 1200) }[symbol] as number;
    const inst = spec.get(symbol)!;
    const sign = direction === 'long' ? 1 : -1;
    const entry = rp(symbol, level[symbol][d] * (1 + U(-0.004, 0.004)));
    const account = chance(0.75) ? usd : inr;
    let riskPct = U(0.005, 0.01);
    if (emotion === 'revenge') riskPct *= U(1.6, 2.2);
    if (emotion === 'greedy') riskPct *= 1.4;
    if (emotion === 'fomo') riskPct *= 1.2;
    const balance = account === usd ? usdBal : inrBal;
    const riskUsd = (balance * riskPct) / (account === inr ? FX : 1);
    const lots = Math.max(0.01, Math.round((riskUsd / (slDist * inst.contractSize)) * 100) / 100);
    const originalStop = rp(symbol, entry - sign * slDist);
    const plannedRR = pick<number>([[1.5, 25], [2, 35], [2.5, 20], [3, 20]]);
    const takeProfit = rp(symbol, entry + sign * slDist * plannedRR);

    // Outcome in R (price distance ÷ stop distance)
    let finalStop = originalStop;
    let rPrice: number;
    let partial = false;
    const roll = rnd();
    if (roll < 0.07) {
      rPrice = U(-0.03, 0.03); // stop moved to breakeven
      finalStop = entry;
    } else if (roll < 0.07 + p) {
      const cutEarly = emotion === 'fear' ? chance(0.7) : chance(0.22);
      rPrice = cutEarly ? U(0.35, plannedRR * 0.7) : plannedRR;
      partial = rPrice >= 1.2 && chance(0.32);
    } else {
      const moved = (emotion === 'revenge' || emotion === 'greedy' || emotion === 'fomo') && chance(0.35);
      if (moved) {
        finalStop = rp(symbol, originalStop - sign * slDist * U(0.4, 0.7));
        rPrice = -Math.abs(entry - finalStop) / slDist;
      } else rPrice = chance(0.2) ? -U(0.3, 0.85) : -U(1.0, 1.08);
    }

    const holdMin = timeframe === 'M5' ? U(8, 75) : timeframe === 'M15' ? U(25, 240) : U(120, 1800);
    const closeMs = Math.floor((openMs + holdMin * 60000) / 60000) * 60000;
    const scaleIn = !partial && rPrice > 0.8 && chance(0.12);

    const executions: Execution[] = [{ id: uuid(), side: 'entry', price: entry, quantity: lots, executedAt: iso(openMs) }];
    let totalQty = lots;
    if (scaleIn) {
      const q2 = Math.max(0.01, Math.round(lots * 0.5 * 100) / 100);
      executions.push({ id: uuid(), side: 'entry', price: rp(symbol, entry + sign * slDist * 0.35), quantity: q2, executedAt: iso(openMs + Math.round(holdMin * 0.3) * 60000) });
      totalQty = Math.round((lots + q2) * 100) / 100;
    }
    const exitPrice = rp(symbol, entry + sign * slDist * rPrice);
    if (partial && lots >= 0.02) {
      const q1 = Math.round((lots / 2) * 100) / 100;
      const first = rp(symbol, entry + sign * slDist);
      const second = rp(symbol, entry + sign * slDist * (2 * rPrice - 1));
      executions.push({ id: uuid(), side: 'exit', price: first, quantity: q1, executedAt: iso(openMs + Math.round(holdMin * 0.45) * 60000) });
      executions.push({ id: uuid(), side: 'exit', price: second, quantity: Math.round((lots - q1) * 100) / 100, executedAt: iso(closeMs) });
    } else {
      executions.push({ id: uuid(), side: 'exit', price: exitPrice, quantity: totalQty, executedAt: iso(closeMs) });
    }

    // Costs (account currency)
    const toAcct = account === inr ? FX : 1;
    const notional = entry * totalQty * inst.contractSize;
    const commissionUsd = symbol === 'XAUUSD' || symbol === 'EURUSD' ? 7 * totalQty : symbol === 'BTCUSD' ? notional * 0.0005 : 0;
    const crossesRollover = Math.floor((openMs - 21 * 3600000) / DAY) !== Math.floor((closeMs - 21 * 3600000) / DAY);
    const swapUsd = crossesRollover ? -totalQty * U(2, 8) * (symbol === 'EURUSD' ? 1 : symbol === 'XAUUSD' ? 3 : 1) : 0;
    const commission = Math.round(commissionUsd * toAcct * 100) / 100;
    const swap = Math.round(swapUsd * toAcct * 100) / 100;

    // Excursions
    const maeDist = rPrice < 0 ? Math.max(Math.abs(rPrice), 1) * slDist * U(1, 1.05) : slDist * U(0.05, 0.85);
    const mfeDist = rPrice > 0 ? slDist * (Math.max(rPrice, 1) + U(0, 0.9)) : slDist * U(0, 1.4);
    const maePrice = rp(symbol, entry - sign * Math.min(maeDist, Math.abs(entry - finalStop) + slDist * 0.02));
    const mfePrice = rp(symbol, entry + sign * mfeDist);

    // Psychology and process
    const disciplined = emotion === 'calm' || emotion === 'confident';
    const complete = chance(disciplined ? 0.85 : emotion === 'fear' ? 0.7 : 0.35);
    const checklist: Checklist = {
      setupIdentified: true,
      htfBiasChecked: true,
      entryReasonWritten: true,
      stopLossDefined: true,
      takeProfitDefined: true,
      riskCalculated: true,
      dailyLimitChecked: true,
      savedAt: iso(openMs - Math.round(U(2, 10)) * 60000),
    };
    if (!complete) {
      const keys = ['htfBiasChecked', 'riskCalculated', 'dailyLimitChecked', 'entryReasonWritten', 'takeProfitDefined'] as const;
      const misses = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < misses; k++) checklist[keys[Math.floor(rnd() * keys.length)]] = false;
    }
    const followedPlan = complete && !['revenge', 'fomo', 'greedy'].includes(emotion) && aligned !== -1 ? chance(0.92) : chance(0.2);
    const confidence = Math.round(
      { calm: U(3, 5), confident: U(4, 5), fomo: U(3, 5), revenge: U(2, 4), fear: U(1, 3), greedy: U(4, 5), bored: U(2, 3) }[emotion],
    );

    const reasons: Record<string, string[]> = {
      'Liquidity sweep': ['Swept Asia low then reclaimed', 'Took previous day high and rejected', 'Equal lows swept into HTF demand'],
      'Break & retest': ['Clean break of range high, retest held', 'Broke structure and retested as support'],
      'Order block': ['Mitigated H1 order block with displacement', 'Reaction from 15m OB inside HTF zone'],
      'Trend pullback': ['Pullback to 50% of impulse in HTF trend', 'Higher low on M15 in bullish HTF'],
      'Range breakout': ['Breakout of 3-hour consolidation', 'Momentum breakout after news candle'],
    };
    const entryReason = reasons[setup][Math.floor(rnd() * reasons[setup].length)];
    const loss = rPrice < -0.05;
    const reflection = loss
      ? emotion === 'revenge'
        ? 'Entered right after a loss to win it back. Size was too big. Should have stepped away.'
        : finalStop !== originalStop
          ? 'Moved my stop instead of accepting the loss. Loss became bigger than planned.'
          : 'Valid setup, stop hit. Execution was fine.'
      : rPrice > 0.05 && rPrice < plannedRR * 0.75
        ? 'Closed early out of fear of giving back profit. Target was still valid.'
        : rPrice > 0.05
          ? 'Followed the plan and let it reach target.'
          : 'Moved stop to breakeven after 1R.';

    const createdAt = iso(closeMs + 5 * 60000);
    trades.push({
      id: uuid(),
      accountId: account.id,
      symbol,
      direction,
      executions,
      originalStop,
      finalStop,
      takeProfit,
      commission,
      swap,
      fees: 0,
      slippage: 0,
      brokerProfit: null,
      maePrice,
      mfePrice,
      setup,
      timeframe,
      htfBias,
      entryReason,
      notes: emotion === 'bored' ? 'Quiet market, nothing clean on my watchlist.' : emotion === 'fomo' ? 'Price was moving fast, jumped in without waiting for the retest.' : '',
      emotion,
      confidence: Math.min(5, Math.max(1, confidence)),
      followedPlan,
      reflection,
      checklist,
      screenshotBefore: null,
      screenshotAfter: null,
      source: 'demo',
      externalId: null,
      needsReview: false,
      createdAt,
      updatedAt: createdAt,
    });

    // Track balances (approximate) for position sizing.
    const realizedUsd = sign * (exitPrice - entry) * totalQty * inst.contractSize;
    if (account === usd) usdBal += realizedUsd - commission + swap;
    else inrBal += realizedUsd * FX - commission + swap;
    lastClose = closeMs;
    lastDay = d;
    lastWasLoss = rPrice < -0.05;
  }

  // Data-quality examples: a few quick-adds awaiting review and two trades without a stop.
  const qa = trades.filter((_, k) => k % 47 === 20).slice(0, 3);
  for (const t of qa) Object.assign(t, { needsReview: true, setup: '', emotion: null, followedPlan: null, checklist: null, entryReason: '', reflection: '', confidence: null, source: 'quick' as const });
  const noStop = trades.filter((_, k) => k % 61 === 7).slice(0, 2);
  for (const t of noStop) Object.assign(t, { originalStop: null, finalStop: null });

  // Two open trades from today.
  const nowMs = Math.min(endDate.getTime(), endUtc + DAY - 60000);
  const openTimes = [nowMs - 3 * 3600000, nowMs - 50 * 60000];
  const openSpecs: ['XAUUSD' | 'EURUSD', 'long' | 'short', number][] = [['XAUUSD', 'long', 7], ['EURUSD', 'short', 0.0015]];
  openSpecs.forEach(([symbol, direction, dist], k) => {
    const sign = direction === 'long' ? 1 : -1;
    const entry = rp(symbol, level[symbol][SPAN]);
    const lots = symbol === 'XAUUSD' ? 0.12 : 0.5;
    const t = iso(Math.floor(openTimes[k] / 60000) * 60000);
    const executions: Execution[] = [{ id: uuid(), side: 'entry', price: entry, quantity: lots, executedAt: t }];
    if (k === 0) executions.push({ id: uuid(), side: 'exit', price: rp(symbol, entry + dist), quantity: 0.06, executedAt: iso(Math.floor((openTimes[k] + 3600000) / 60000) * 60000) });
    trades.push({
      ...trades[trades.length - 1],
      id: uuid(),
      accountId: usd.id,
      symbol,
      direction,
      executions,
      originalStop: rp(symbol, entry - sign * dist),
      finalStop: k === 0 ? entry : rp(symbol, entry - sign * dist),
      takeProfit: rp(symbol, entry + sign * dist * 2.5),
      commission: 0,
      swap: 0,
      maePrice: null,
      mfePrice: null,
      emotion: 'calm',
      htfBias: direction === 'long' ? 'bullish' : 'bearish',
      followedPlan: true,
      confidence: 4,
      reflection: '',
      createdAt: t,
      updatedAt: t,
    });
  });

  return {
    accounts: [usd, inr],
    cashFlows,
    instruments,
    trades,
    settings: { ...DEFAULT_SETTINGS, fxRates: { USDINR: FX } },
  };
}
