// In-browser store. Demo mode keeps data in memory only (reset on reload);
// local mode persists to localStorage (used when no Supabase project is configured).
import { datasetSchema } from '../engine/backup';
import { DEFAULT_INSTRUMENTS } from '../engine/instruments';
import type { Account, CashFlow, Dataset, Instrument, Settings, Trade } from '../engine/types';
import { DEFAULT_SETTINGS } from '../engine/types';
import { localDelete, localGet, localPut } from './images';
import { newId, type DataStore, type StoreKind } from './store';

const LS_KEY = 'trade-iq-local-v1';

export function emptyDataset(): Dataset {
  return {
    accounts: [],
    cashFlows: [],
    instruments: DEFAULT_INSTRUMENTS.map((i) => ({ ...i, id: newId() })),
    trades: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const copy = list.slice();
  copy[i] = item;
  return copy;
}

export class MemoryStore implements DataStore {
  kind: StoreKind;
  private ds: Dataset;
  private persist: boolean;

  constructor(kind: 'demo' | 'local', initial?: Dataset) {
    this.kind = kind;
    this.persist = kind === 'local';
    this.ds = initial ? clone(initial) : emptyDataset();
    if (this.persist) {
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) {
          const parsed = datasetSchema.safeParse(JSON.parse(raw));
          if (parsed.success) this.ds = parsed.data as Dataset;
        }
      } catch {
        /* storage unavailable — stays in memory */
      }
    }
  }

  private save() {
    if (!this.persist) return;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(this.ds));
    } catch (e) {
      throw new Error('Browser storage is full or unavailable. Export a backup and connect Supabase for permanent storage.');
    }
  }

  async load(): Promise<Dataset> {
    return clone(this.ds);
  }
  async upsertTrades(trades: Trade[]) {
    for (const t of trades) this.ds.trades = upsert(this.ds.trades, clone(t));
    this.save();
  }
  async deleteTrade(id: string) {
    this.ds.trades = this.ds.trades.filter((t) => t.id !== id);
    this.save();
  }
  async upsertAccount(a: Account) {
    this.ds.accounts = upsert(this.ds.accounts, clone(a));
    this.save();
  }
  async deleteAccount(id: string) {
    if (this.ds.trades.some((t) => t.accountId === id)) throw new Error('This account has trades. Archive it instead, or delete its trades first.');
    this.ds.accounts = this.ds.accounts.filter((a) => a.id !== id);
    this.ds.cashFlows = this.ds.cashFlows.filter((c) => c.accountId !== id);
    this.save();
  }
  async upsertCashFlow(c: CashFlow) {
    this.ds.cashFlows = upsert(this.ds.cashFlows, clone(c));
    this.save();
  }
  async deleteCashFlow(id: string) {
    this.ds.cashFlows = this.ds.cashFlows.filter((c) => c.id !== id);
    this.save();
  }
  async upsertInstrument(i: Instrument) {
    if (this.ds.instruments.some((x) => x.symbol === i.symbol && x.id !== i.id)) throw new Error(`${i.symbol} already exists.`);
    this.ds.instruments = upsert(this.ds.instruments, clone(i));
    this.save();
  }
  async deleteInstrument(id: string) {
    const inst = this.ds.instruments.find((i) => i.id === id);
    if (inst && this.ds.trades.some((t) => t.symbol === inst.symbol)) throw new Error(`${inst.symbol} is used by trades and cannot be deleted.`);
    this.ds.instruments = this.ds.instruments.filter((i) => i.id !== id);
    this.save();
  }
  async saveSettings(s: Settings) {
    this.ds.settings = clone(s);
    this.save();
  }
  async replaceAll(ds: Dataset) {
    this.ds = clone(ds);
    this.save();
  }
  async uploadScreenshot(tradeId: string, kind: 'before' | 'after', blob: Blob) {
    const key = `${tradeId}/${kind}-${Date.now()}.jpg`;
    await localPut(key, blob, this.persist);
    return `local:${key}`;
  }
  async screenshotUrl(ref: string) {
    if (!ref.startsWith('local:')) return null;
    const blob = await localGet(ref.slice(6));
    return blob ? URL.createObjectURL(blob) : null;
  }
  async deleteScreenshot(ref: string) {
    if (ref.startsWith('local:')) await localDelete(ref.slice(6));
  }
}
