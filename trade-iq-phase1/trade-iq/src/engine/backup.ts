// Backup (JSON) and export (CSV) formats, with strict validation on restore.
import { z } from 'zod';
import { formatDateTime } from './time';
import type { TradeMetrics } from './trade';
import type { Dataset } from './types';

const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid timestamp');
const num = z.number().finite();
const nnum = num.nullable();

export const accountSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  type: z.enum(['personal', 'prop']),
  currency: z.enum(['USD', 'INR']),
  broker: z.string().max(80),
  startingBalance: num.min(0),
  startedAt: iso,
  archived: z.boolean(),
});

export const cashFlowSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  type: z.enum(['deposit', 'withdrawal']),
  amount: num.positive(),
  occurredAt: iso,
  note: z.string().max(500),
});

export const instrumentSchema = z.object({
  id: z.string().min(1),
  symbol: z.string().min(1).max(20),
  displayName: z.string().max(60),
  contractSize: num.positive(),
  tickSize: num.positive(),
  tickValue: num.positive(),
  pipSize: num.positive(),
  pipValue: num.positive(),
  baseCurrency: z.string().max(10),
  quoteCurrency: z.string().min(3).max(10),
  brokerSymbols: z.array(z.string().max(30)),
});

export const executionSchema = z.object({
  id: z.string().min(1),
  side: z.enum(['entry', 'exit']),
  price: num.positive(),
  quantity: num.positive(),
  executedAt: iso,
});

export const checklistSchema = z.object({
  setupIdentified: z.boolean(),
  htfBiasChecked: z.boolean(),
  entryReasonWritten: z.boolean(),
  stopLossDefined: z.boolean(),
  takeProfitDefined: z.boolean(),
  riskCalculated: z.boolean(),
  dailyLimitChecked: z.boolean(),
  savedAt: iso.nullable(),
});

export const tradeSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  symbol: z.string().min(1),
  direction: z.enum(['long', 'short']),
  executions: z.array(executionSchema).min(1),
  originalStop: nnum,
  finalStop: nnum,
  takeProfit: nnum,
  commission: num.min(0),
  swap: num,
  fees: num.min(0),
  slippage: num.min(0),
  brokerProfit: nnum,
  maePrice: nnum,
  mfePrice: nnum,
  setup: z.string().max(80),
  timeframe: z.string().max(10),
  htfBias: z.enum(['bullish', 'bearish', 'neutral']).nullable(),
  entryReason: z.string().max(4000),
  notes: z.string().max(8000),
  emotion: z.enum(['calm', 'fomo', 'revenge', 'fear', 'greedy', 'bored', 'confident']).nullable(),
  confidence: z.number().int().min(1).max(5).nullable(),
  followedPlan: z.boolean().nullable(),
  reflection: z.string().max(8000),
  checklist: checklistSchema.nullable(),
  screenshotBefore: z.string().nullable(),
  screenshotAfter: z.string().nullable(),
  source: z.enum(['manual', 'quick', 'mt5', 'csv', 'demo']),
  externalId: z.string().nullable(),
  needsReview: z.boolean(),
  createdAt: iso,
  updatedAt: iso,
});

export const settingsSchema = z.object({
  timezone: z.string().min(1),
  baseCurrency: z.enum(['USD', 'INR']),
  fxRates: z.record(z.string(), num.positive()),
  breakevenR: num.min(0).max(1),
  sessions: z.array(z.object({ name: z.string().min(1), startUtc: num.min(0).max(24), endUtc: num.min(0).max(24) })),
  setups: z.array(z.string()),
  timeframes: z.array(z.string()),
  edgeMinSample: z.number().int().min(5).max(500),
});

export const datasetSchema = z.object({
  accounts: z.array(accountSchema),
  cashFlows: z.array(cashFlowSchema),
  instruments: z.array(instrumentSchema),
  trades: z.array(tradeSchema),
  settings: settingsSchema,
});

export const BACKUP_VERSION = 1;

export interface BackupFile {
  app: 'trade-iq';
  version: number;
  exportedAt: string;
  counts: { accounts: number; cashFlows: number; instruments: number; trades: number };
  data: Dataset;
}

export function makeBackup(ds: Dataset, now = new Date()): BackupFile {
  return {
    app: 'trade-iq',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    counts: { accounts: ds.accounts.length, cashFlows: ds.cashFlows.length, instruments: ds.instruments.length, trades: ds.trades.length },
    data: ds,
  };
}

export type RestoreCheck = { ok: true; data: Dataset; warnings: string[] } | { ok: false; errors: string[] };

/** Validate a backup before anything is replaced. Checks schema and cross-references. */
export function validateBackup(json: unknown): RestoreCheck {
  if (!json || typeof json !== 'object' || (json as { app?: string }).app !== 'trade-iq') return { ok: false, errors: ['This is not a TRADE IQ backup file.'] };
  const v = (json as { version?: number }).version;
  if (v !== BACKUP_VERSION) return { ok: false, errors: [`Unsupported backup version ${v}.`] };
  const parsed = datasetSchema.safeParse((json as { data?: unknown }).data);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.slice(0, 12).map((i) => `${i.path.join('.')}: ${i.message}`) };
  }
  const data = parsed.data as Dataset;
  const errors: string[] = [];
  const warnings: string[] = [];
  const accIds = new Set(data.accounts.map((a) => a.id));
  const symbols = new Set(data.instruments.map((i) => i.symbol));
  const ids = new Set<string>();
  for (const t of data.trades) {
    if (ids.has(t.id)) errors.push(`Duplicate trade id ${t.id}.`);
    ids.add(t.id);
    if (!accIds.has(t.accountId)) errors.push(`Trade ${t.id} references a missing account.`);
    if (!symbols.has(t.symbol)) warnings.push(`Trade ${t.id}: instrument ${t.symbol} has no specification.`);
  }
  for (const c of data.cashFlows) if (!accIds.has(c.accountId)) errors.push(`Cash flow ${c.id} references a missing account.`);
  const screenshots = data.trades.filter((t) => t.screenshotBefore || t.screenshotAfter).length;
  if (screenshots) warnings.push(`${screenshots} trades reference screenshots. Screenshot files are stored separately and are not inside this backup.`);
  return errors.length ? { ok: false, errors: errors.slice(0, 12) } : { ok: true, data, warnings: warnings.slice(0, 12) };
}

function csvCell(v: unknown): string {
  if (v == null) return '';
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(Math.round(v * 1e8) / 1e8) : '') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Record<string, unknown>[], headers: string[]): string {
  return [headers.join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))].join('\r\n');
}

/** One row per trading idea, with calculated metrics. Money columns are in the account currency. */
export function tradesToCsv(metrics: TradeMetrics[], accountNames: Map<string, string>, tz: string): string {
  const headers = [
    'trade_id', 'account', 'currency', 'symbol', 'direction', 'status', `open_time (${tz})`, `close_time (${tz})`, 'open_time_utc', 'close_time_utc',
    'entry_qty', 'avg_entry', 'avg_exit', 'executions', 'original_stop', 'final_stop', 'take_profit',
    'gross_pnl', 'commission', 'swap', 'fees', 'slippage', 'net_pnl', 'planned_risk', 'actual_risk', 'risk_pct', 'r_multiple', 'planned_rr', 'achieved_rr',
    'mae_price', 'mfe_price', 'holding_minutes', 'session', 'setup', 'timeframe', 'htf_bias', 'emotion', 'confidence', 'followed_plan', 'outcome',
    'entry_reason', 'notes', 'reflection', 'source', 'external_id',
  ];
  const rows = metrics.map((m) => {
    const t = m.trade;
    return {
      trade_id: t.id,
      account: accountNames.get(t.accountId) ?? t.accountId,
      currency: m.accountCurrency,
      symbol: t.symbol,
      direction: t.direction,
      status: m.status,
      [`open_time (${tz})`]: m.openedAt ? formatDateTime(m.openedAt, tz) : '',
      [`close_time (${tz})`]: m.closedAt ? formatDateTime(m.closedAt, tz) : '',
      open_time_utc: m.openedAt,
      close_time_utc: m.closedAt,
      entry_qty: m.exec.entryQty,
      avg_entry: m.exec.avgEntry,
      avg_exit: m.exec.avgExit,
      executions: t.executions.map((e) => `${e.side}:${e.quantity}@${e.price}@${e.executedAt}`).join(' | '),
      original_stop: t.originalStop,
      final_stop: t.finalStop,
      take_profit: t.takeProfit,
      gross_pnl: m.grossAcct,
      commission: t.commission,
      swap: t.swap,
      fees: t.fees,
      slippage: t.slippage,
      net_pnl: m.netAcct,
      planned_risk: m.plannedRiskAcct,
      actual_risk: m.actualRiskAcct,
      risk_pct: m.riskPct != null ? m.riskPct * 100 : null,
      r_multiple: m.rMultiple,
      planned_rr: m.plannedRR,
      achieved_rr: m.achievedRR,
      mae_price: t.maePrice,
      mfe_price: t.mfePrice,
      holding_minutes: m.holdingMinutes,
      session: m.session,
      setup: t.setup,
      timeframe: t.timeframe,
      htf_bias: t.htfBias,
      emotion: t.emotion,
      confidence: t.confidence,
      followed_plan: t.followedPlan == null ? '' : t.followedPlan ? 'yes' : 'no',
      outcome: m.outcome,
      entry_reason: t.entryReason,
      notes: t.notes,
      reflection: t.reflection,
      source: t.source,
      external_id: t.externalId,
    };
  });
  return toCsv(rows, headers);
}
