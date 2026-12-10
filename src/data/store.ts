import type { Account, CashFlow, Dataset, Instrument, Settings, Trade } from '../engine/types';

export type StoreKind = 'demo' | 'local' | 'supabase';

/** Every storage backend implements the same interface, so the UI never knows which one it uses. */
export interface DataStore {
  kind: StoreKind;
  load(): Promise<Dataset>;
  upsertTrades(trades: Trade[]): Promise<void>;
  deleteTrade(id: string): Promise<void>;
  upsertAccount(a: Account): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  upsertCashFlow(c: CashFlow): Promise<void>;
  deleteCashFlow(id: string): Promise<void>;
  upsertInstrument(i: Instrument): Promise<void>;
  deleteInstrument(id: string): Promise<void>;
  saveSettings(s: Settings): Promise<void>;
  replaceAll(ds: Dataset): Promise<void>;
  uploadScreenshot(tradeId: string, kind: 'before' | 'after', blob: Blob): Promise<string>;
  screenshotUrl(ref: string): Promise<string | null>;
  deleteScreenshot(ref: string): Promise<void>;
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // Fallback for very old browsers
  const b = new Uint8Array(16);
  (globalThis.crypto as Crypto).getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
