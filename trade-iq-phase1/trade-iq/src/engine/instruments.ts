import type { Instrument } from './types';

/**
 * Starting specifications only. Brokers differ (US30 is 1 USD/point per lot at some brokers,
 * 10 USD/point at others), so every value is editable in Settings → Instruments and should be
 * checked against the broker's contract specification.
 */
export const DEFAULT_INSTRUMENTS: Omit<Instrument, 'id'>[] = [
  {
    symbol: 'XAUUSD',
    displayName: 'Gold (XAUUSD)',
    contractSize: 100,
    tickSize: 0.01,
    tickValue: 1,
    pipSize: 0.1,
    pipValue: 10,
    baseCurrency: 'XAU',
    quoteCurrency: 'USD',
    brokerSymbols: ['XAUUSD', 'GOLD', 'XAUUSD.m', 'XAUUSDm', 'XAUUSD.a'],
  },
  {
    symbol: 'US30',
    displayName: 'Dow Jones (US30)',
    contractSize: 1,
    tickSize: 0.1,
    tickValue: 0.1,
    pipSize: 1,
    pipValue: 1,
    baseCurrency: 'US30',
    quoteCurrency: 'USD',
    brokerSymbols: ['US30', 'DJ30', 'US30.cash', 'WS30', 'US30m', 'DJI30', 'USA30'],
  },
  {
    symbol: 'EURUSD',
    displayName: 'EURUSD',
    contractSize: 100000,
    tickSize: 0.00001,
    tickValue: 1,
    pipSize: 0.0001,
    pipValue: 10,
    baseCurrency: 'EUR',
    quoteCurrency: 'USD',
    brokerSymbols: ['EURUSD', 'EURUSD.m', 'EURUSDm', 'EURUSD.a'],
  },
  {
    symbol: 'BTCUSD',
    displayName: 'Bitcoin (BTC)',
    contractSize: 1,
    tickSize: 0.01,
    tickValue: 0.01,
    pipSize: 1,
    pipValue: 1,
    baseCurrency: 'BTC',
    quoteCurrency: 'USD',
    brokerSymbols: ['BTCUSD', 'BTCUSDT', 'BTCUSD.m', 'BTCUSDm', 'BTC'],
  },
];

/** Resolve a broker symbol (e.g. "XAUUSD.m", "GOLD") to a canonical instrument. Case-insensitive. */
export function resolveSymbol(raw: string, instruments: Instrument[]): Instrument | undefined {
  const s = raw.trim().toUpperCase();
  if (!s) return undefined;
  return (
    instruments.find((i) => i.symbol.toUpperCase() === s) ??
    instruments.find((i) => i.brokerSymbols.some((b) => b.trim().toUpperCase() === s))
  );
}

/** Tick value should equal tick size × contract size (quote currency). */
export function specInconsistency(i: Instrument): string | null {
  const expectTick = i.tickSize * i.contractSize;
  if (Math.abs(expectTick - i.tickValue) > Math.max(1e-9, Math.abs(expectTick) * 1e-6)) {
    return `Tick value ${i.tickValue} ≠ tick size × contract size (${expectTick}). P&L uses contract size.`;
  }
  const expectPip = i.pipSize * i.contractSize;
  if (Math.abs(expectPip - i.pipValue) > Math.max(1e-9, Math.abs(expectPip) * 1e-6)) {
    return `Pip value ${i.pipValue} ≠ pip size × contract size (${expectPip}). P&L uses contract size.`;
  }
  return null;
}
