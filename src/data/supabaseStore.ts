// Supabase-backed store: Postgres tables with Row Level Security, atomic RPCs for trades
// and restores, and a private Storage bucket for screenshots.
import type { SupabaseClient } from '@supabase/supabase-js';
import { settingsSchema } from '../engine/backup';
import { DEFAULT_INSTRUMENTS } from '../engine/instruments';
import type { Account, CashFlow, Checklist, Dataset, Execution, Instrument, Settings, Trade } from '../engine/types';
import { DEFAULT_SETTINGS } from '../engine/types';
import { newId, type DataStore } from './store';

type Row = Record<string, unknown>;
const n = (v: unknown): number => Number(v);
const nn = (v: unknown): number | null => (v == null ? null : Number(v));
const s = (v: unknown): string => (v == null ? '' : String(v));

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export const accountToRow = (a: Account) => ({
  id: a.id, name: a.name, type: a.type, currency: a.currency, broker: a.broker,
  starting_balance: a.startingBalance, started_at: a.startedAt, archived: a.archived,
});
const rowToAccount = (r: Row): Account => ({
  id: s(r.id), name: s(r.name), type: r.type as Account['type'], currency: r.currency as Account['currency'], broker: s(r.broker),
  startingBalance: n(r.starting_balance), startedAt: new Date(s(r.started_at)).toISOString(), archived: !!r.archived,
});

export const cashToRow = (c: CashFlow) => ({ id: c.id, account_id: c.accountId, type: c.type, amount: c.amount, occurred_at: c.occurredAt, note: c.note });
const rowToCash = (r: Row): CashFlow => ({
  id: s(r.id), accountId: s(r.account_id), type: r.type as CashFlow['type'], amount: n(r.amount), occurredAt: new Date(s(r.occurred_at)).toISOString(), note: s(r.note),
});

export const instToRow = (i: Instrument) => ({
  id: i.id, symbol: i.symbol, display_name: i.displayName, contract_size: i.contractSize, tick_size: i.tickSize, tick_value: i.tickValue,
  pip_size: i.pipSize, pip_value: i.pipValue, base_currency: i.baseCurrency, quote_currency: i.quoteCurrency, broker_symbols: i.brokerSymbols,
});
const rowToInst = (r: Row): Instrument => ({
  id: s(r.id), symbol: s(r.symbol), displayName: s(r.display_name), contractSize: n(r.contract_size), tickSize: n(r.tick_size), tickValue: n(r.tick_value),
  pipSize: n(r.pip_size), pipValue: n(r.pip_value), baseCurrency: s(r.base_currency), quoteCurrency: s(r.quote_currency), brokerSymbols: (r.broker_symbols as string[]) ?? [],
});

export const tradeToRow = (t: Trade) => ({
  id: t.id, account_id: t.accountId, symbol: t.symbol, direction: t.direction,
  original_stop: t.originalStop, final_stop: t.finalStop, take_profit: t.takeProfit,
  commission: t.commission, swap: t.swap, fees: t.fees, slippage: t.slippage, broker_profit: t.brokerProfit,
  mae_price: t.maePrice, mfe_price: t.mfePrice, setup: t.setup, timeframe: t.timeframe, htf_bias: t.htfBias,
  entry_reason: t.entryReason, notes: t.notes, emotion: t.emotion, confidence: t.confidence, followed_plan: t.followedPlan,
  reflection: t.reflection, checklist: t.checklist, screenshot_before: t.screenshotBefore, screenshot_after: t.screenshotAfter,
  source: t.source, external_id: t.externalId, needs_review: t.needsReview, created_at: t.createdAt, updated_at: t.updatedAt,
});
export const execToRow = (e: Execution, tradeId: string) => ({ id: e.id, trade_id: tradeId, side: e.side, price: e.price, quantity: e.quantity, executed_at: e.executedAt });
const rowToTrade = (r: Row): Trade => ({
  id: s(r.id), accountId: s(r.account_id), symbol: s(r.symbol), direction: r.direction as Trade['direction'],
  executions: ((r.executions as Row[]) ?? [])
    .map((e) => ({ id: s(e.id), side: e.side as Execution['side'], price: n(e.price), quantity: n(e.quantity), executedAt: new Date(s(e.executed_at)).toISOString() }))
    .sort((a, b) => (a.executedAt < b.executedAt ? -1 : 1)),
  originalStop: nn(r.original_stop), finalStop: nn(r.final_stop), takeProfit: nn(r.take_profit),
  commission: n(r.commission), swap: n(r.swap), fees: n(r.fees), slippage: n(r.slippage), brokerProfit: nn(r.broker_profit),
  maePrice: nn(r.mae_price), mfePrice: nn(r.mfe_price), setup: s(r.setup), timeframe: s(r.timeframe), htfBias: (r.htf_bias as Trade['htfBias']) ?? null,
  entryReason: s(r.entry_reason), notes: s(r.notes), emotion: (r.emotion as Trade['emotion']) ?? null, confidence: nn(r.confidence),
  followedPlan: (r.followed_plan as boolean | null) ?? null, reflection: s(r.reflection), checklist: (r.checklist as Checklist | null) ?? null,
  screenshotBefore: (r.screenshot_before as string | null) ?? null, screenshotAfter: (r.screenshot_after as string | null) ?? null,
  source: r.source as Trade['source'], externalId: (r.external_id as string | null) ?? null, needsReview: !!r.needs_review,
  createdAt: new Date(s(r.created_at)).toISOString(), updatedAt: new Date(s(r.updated_at)).toISOString(),
});

/** PostgREST returns at most 1000 rows per request by default, so read in pages. */
async function selectAll(client: SupabaseClient, table: string, columns = '*', orderBy = 'id'): Promise<Row[]> {
  const out: Row[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const rows = check(await client.from(table).select(columns).order(orderBy).range(from, from + page - 1)) as unknown as Row[];
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

export class SupabaseStore implements DataStore {
  kind = 'supabase' as const;
  constructor(private client: SupabaseClient, private userId: string) {}

  async load(): Promise<Dataset> {
    const [accounts, cash, insts, trades, settingsRows] = await Promise.all([
      selectAll(this.client, 'accounts'),
      selectAll(this.client, 'cash_flows'),
      selectAll(this.client, 'instruments'),
      selectAll(this.client, 'trades', '*, executions(*)'),
      selectAll(this.client, 'user_settings', 'user_id, data', 'user_id'),
    ]);
    let instruments = insts.map(rowToInst);
    if (!instruments.length) {
      // First sign-in: create editable default instrument specifications.
      instruments = DEFAULT_INSTRUMENTS.map((i) => ({ ...i, id: newId() }));
      check(await this.client.from('instruments').insert(instruments.map(instToRow)));
    }
    const parsed = settingsRows[0] ? settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...(settingsRows[0].data as object) }) : null;
    return {
      accounts: accounts.map(rowToAccount),
      cashFlows: cash.map(rowToCash),
      instruments,
      trades: trades.map(rowToTrade),
      settings: parsed?.success ? (parsed.data as Settings) : { ...DEFAULT_SETTINGS },
    };
  }

  async upsertTrades(trades: Trade[]) {
    for (let i = 0; i < trades.length; i += 200) {
      const chunk = trades.slice(i, i + 200);
      const items = chunk.map((t) => ({ trade: tradeToRow(t), executions: t.executions.map((e) => execToRow(e, t.id)) }));
      check(await this.client.rpc('save_trades', { p_items: items }));
    }
  }
  async deleteTrade(id: string) {
    check(await this.client.from('trades').delete().eq('id', id));
  }
  async upsertAccount(a: Account) {
    check(await this.client.from('accounts').upsert(accountToRow(a)));
  }
  async deleteAccount(id: string) {
    const res = await this.client.from('accounts').delete().eq('id', id);
    if (res.error) throw new Error(res.error.code === '23503' ? 'This account has trades. Archive it instead, or delete its trades first.' : res.error.message);
  }
  async upsertCashFlow(c: CashFlow) {
    check(await this.client.from('cash_flows').upsert(cashToRow(c)));
  }
  async deleteCashFlow(id: string) {
    check(await this.client.from('cash_flows').delete().eq('id', id));
  }
  async upsertInstrument(i: Instrument) {
    check(await this.client.from('instruments').upsert(instToRow(i)));
  }
  async deleteInstrument(id: string) {
    check(await this.client.from('instruments').delete().eq('id', id));
  }
  async saveSettings(st: Settings) {
    check(await this.client.from('user_settings').upsert({ user_id: this.userId, data: st, updated_at: new Date().toISOString() }));
  }
  async replaceAll(ds: Dataset) {
    const payload = {
      accounts: ds.accounts.map(accountToRow),
      cash_flows: ds.cashFlows.map(cashToRow),
      instruments: ds.instruments.map(instToRow),
      trades: ds.trades.map(tradeToRow),
      executions: ds.trades.flatMap((t) => t.executions.map((e) => execToRow(e, t.id))),
      settings: ds.settings,
    };
    check(await this.client.rpc('restore_backup', { p: payload }));
  }
  async uploadScreenshot(tradeId: string, kind: 'before' | 'after', blob: Blob) {
    const path = `${this.userId}/${tradeId}/${kind}-${Date.now()}.jpg`;
    check(await this.client.storage.from('screenshots').upload(path, blob, { contentType: 'image/jpeg', upsert: false }));
    return `sb:${path}`;
  }
  async screenshotUrl(ref: string) {
    if (!ref.startsWith('sb:')) return null;
    const res = await this.client.storage.from('screenshots').createSignedUrl(ref.slice(3), 3600);
    return res.data?.signedUrl ?? null;
  }
  async deleteScreenshot(ref: string) {
    if (ref.startsWith('sb:')) await this.client.storage.from('screenshots').remove([ref.slice(3)]);
  }
}
