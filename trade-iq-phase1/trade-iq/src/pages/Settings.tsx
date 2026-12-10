import { useMemo, useRef, useState } from 'react';
import { makeBackup, tradesToCsv, validateBackup } from '../engine/backup';
import { computeMetrics } from '../engine/index';
import { dataQuality, ISSUE_TITLES, type Issue, type IssueCode } from '../engine/integrity';
import { specInconsistency } from '../engine/instruments';
import { formatNum } from '../engine/money';
import { isValidTimeZone, zonedParts } from '../engine/time';
import type { Dataset, Instrument, SessionWindow, Settings as S } from '../engine/types';
import { downloadText, readJsonFile } from '../data/files';
import { newId } from '../data/store';
import { supabaseConfigured } from '../data/supabaseClient';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, Confirm, cx, Field, Input, Modal, Notice, PageHeader, Segmented, TextArea, Toggle } from '../ui/kit';
import { parseFloatSafe } from './util';

const ZONES = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
})();

const TABS = ['General', 'Instruments', 'Data & backup', 'Data quality'] as const;
type Tab = (typeof TABS)[number];

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('General');
  return (
    <div>
      <PageHeader title="Settings & Data" subtitle="Preferences, instrument specifications, backups and data quality" />
      <div className="mb-4 flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx('h-8 rounded-lg border px-3 text-xs', tab === t ? 'border-accent bg-accent/10 text-ink' : 'border-line text-muted hover:text-ink')}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'General' && <General />}
      {tab === 'Instruments' && <Instruments />}
      {tab === 'Data & backup' && <DataBackup />}
      {tab === 'Data quality' && <Quality />}
    </div>
  );
}

function General() {
  const { ds, saveSettings, demo, setDemo, kind } = useApp();
  const [s, setS] = useState<S>(ds.settings);
  const [rate, setRate] = useState(String(ds.settings.fxRates.USDINR ?? ''));
  const [be, setBe] = useState(String(ds.settings.breakevenR));
  const [setups, setSetups] = useState(ds.settings.setups.join('\n'));
  const [tfs, setTfs] = useState(ds.settings.timeframes.join('\n'));
  const [err, setErr] = useState<Record<string, string>>({});
  const save = () => {
    const e: Record<string, string> = {};
    if (!isValidTimeZone(s.timezone)) e.tz = 'Unknown timezone (use an IANA name like Asia/Kolkata).';
    const r = parseFloatSafe(rate);
    if (r == null || r <= 0) e.rate = 'Enter a positive rate.';
    const b = parseFloatSafe(be);
    if (b == null || b < 0 || b > 1) e.be = 'Between 0 and 1.';
    s.sessions.forEach((w, i) => {
      if (!w.name.trim() || !(w.startUtc >= 0 && w.startUtc <= 24) || !(w.endUtc >= 0 && w.endUtc <= 24) || w.startUtc === w.endUtc) e[`s${i}`] = 'Name and hours 0–24 (start ≠ end).';
    });
    setErr(e);
    if (Object.keys(e).length) return;
    saveSettings({
      ...s,
      fxRates: { ...s.fxRates, USDINR: r as number },
      breakevenR: b as number,
      setups: [...new Set(setups.split('\n').map((x) => x.trim()).filter(Boolean))],
      timeframes: [...new Set(tfs.split('\n').map((x) => x.trim()).filter(Boolean))],
      sessions: s.sessions.map((w) => ({ ...w, name: w.name.trim() })),
    });
  };
  const localHour = (h: number) => {
    const d = new Date(Date.UTC(2026, 0, 15, Math.floor(h), Math.round((h % 1) * 60)));
    const p = zonedParts(d, isValidTimeZone(s.timezone) ? s.timezone : 'UTC');
    return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  };
  const setSession = (i: number, patch: Partial<SessionWindow>) => setS({ ...s, sessions: s.sessions.map((w, k) => (k === i ? { ...w, ...patch } : w)) });

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Card title="Preferences">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Timezone" error={err.tz} hint="Used for weekday, hour and calendar day. Data is stored in UTC." className="col-span-2">
            <Input list="tz-list" value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} />
            <datalist id="tz-list">{ZONES.map((z) => <option key={z} value={z} />)}</datalist>
          </Field>
          <Field label="Base currency" hint="For views that mix USD and INR accounts">
            <Segmented value={s.baseCurrency} onChange={(v) => setS({ ...s, baseCurrency: v })} className="w-full" options={[{ value: 'USD', label: 'USD' }, { value: 'INR', label: 'INR' }]} />
          </Field>
          <Field label="1 USD = ? INR" error={err.rate} hint="Converts USD-quoted P&L for INR accounts and mixed views">
            <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
          </Field>
          <Field label="Breakeven band (R)" error={err.be} hint="|R| at or below this is breakeven">
            <Input inputMode="decimal" value={be} onChange={(e) => setBe(e.target.value)} />
          </Field>
          <Field label="Edge Finder minimum trades" hint="Groups below this are never named 'best'">
            <Input type="number" min={5} max={500} value={s.edgeMinSample} onChange={(e) => setS({ ...s, edgeMinSample: Math.max(5, Math.min(500, Number(e.target.value) || 20)) })} />
          </Field>
        </div>
        <Notice className="mt-3">One fixed USD/INR rate is used for all history. Imported MT5 trades use the broker's own profit figure, so their P&L is exact in the account currency.</Notice>
      </Card>
      <Card title="Trading sessions (UTC)" subtitle={`First matching window wins. Local times shown in ${s.timezone}.`}>
        <div className="space-y-2">
          {s.sessions.map((w, i) => (
            <div key={i}>
              <div className="grid grid-cols-[1fr_80px_80px_32px] items-center gap-2">
                <Input value={w.name} onChange={(e) => setSession(i, { name: e.target.value })} aria-label="Session name" />
                <Input type="number" step="0.5" min={0} max={24} value={w.startUtc} onChange={(e) => setSession(i, { startUtc: Number(e.target.value) })} aria-label="Start hour UTC" />
                <Input type="number" step="0.5" min={0} max={24} value={w.endUtc} onChange={(e) => setSession(i, { endUtc: Number(e.target.value) })} aria-label="End hour UTC" />
                <button className="text-dim hover:text-neg-text" onClick={() => setS({ ...s, sessions: s.sessions.filter((_, k) => k !== i) })} aria-label="Remove session">✕</button>
              </div>
              <div className="mt-0.5 text-[11px] text-dim">{err[`s${i}`] ? <span className="text-neg-text">{err[`s${i}`]}</span> : `${localHour(w.startUtc)} – ${localHour(w.endUtc)} local`}</div>
            </div>
          ))}
        </div>
        <Button size="sm" className="mt-2" icon="plus" onClick={() => setS({ ...s, sessions: [...s.sessions, { name: 'New session', startUtc: 21, endUtc: 24 }] })}>Add session</Button>
        <p className="mt-2 text-[11px] text-dim">Anything outside these windows is “Off-hours”. Changing sessions re-classifies all trades instantly.</p>
      </Card>
      <Card title="Setups" subtitle="One per line — shown in trade forms and filters">
        <TextArea rows={6} value={setups} onChange={(e) => setSetups(e.target.value)} />
      </Card>
      <Card title="Timeframes" subtitle="One per line">
        <TextArea rows={6} value={tfs} onChange={(e) => setTfs(e.target.value)} />
      </Card>
      <Card title="Mode" className="xl:col-span-2">
        <div className="flex flex-wrap items-center gap-4">
          <Toggle checked={demo} onChange={setDemo} label="Demo mode (150 sample trades, nothing saved)" />
          <Badge tone={kind === 'supabase' ? 'pos' : kind === 'local' ? 'neutral' : 'warn'}>
            {kind === 'supabase' ? 'Connected to Supabase' : kind === 'local' ? 'Saving in this browser only' : 'Demo data'}
          </Badge>
          {!supabaseConfigured && <span className="text-xs text-dim">No Supabase project configured for this build — see docs/SETUP.md.</span>}
        </div>
      </Card>
      <div className="xl:col-span-2 flex justify-end">
        <Button variant="primary" onClick={save}>Save settings</Button>
      </div>
    </div>
  );
}

function Instruments() {
  const { ds, deleteInstrument } = useApp();
  const [edit, setEdit] = useState<Instrument | null>(null);
  const [del, setDel] = useState<Instrument | null>(null);
  return (
    <Card title="Instrument specifications" subtitle="Brokers differ — check these against your broker's contract specification. P&L = price change × lots × contract size." actions={<Button size="sm" icon="plus" onClick={() => setEdit({ id: newId(), symbol: '', displayName: '', contractSize: 1, tickSize: 0.01, tickValue: 0.01, pipSize: 1, pipValue: 1, baseCurrency: '', quoteCurrency: 'USD', brokerSymbols: [] })}>Add instrument</Button>}>
      <div className="overflow-x-auto">
        <table className="num w-full min-w-[760px] text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-dim">
            <tr className="border-b border-line">
              {['Symbol', 'Contract size', 'Tick size', 'Tick value', 'Pip size', 'Pip value', 'Base / quote', 'Broker symbols', ''].map((h) => (
                <th key={h} className="px-2 py-2 text-left font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ds.instruments.map((i) => {
              const warn = specInconsistency(i);
              const used = ds.trades.filter((t) => t.symbol === i.symbol).length;
              return (
                <tr key={i.id} className="border-b border-line/60">
                  <td className="px-2 py-2 font-medium text-ink">{i.symbol}<div className="text-[10px] font-normal text-dim">{i.displayName} · {used} trades</div></td>
                  <td className="px-2 py-2">{i.contractSize}</td>
                  <td className="px-2 py-2">{i.tickSize}</td>
                  <td className={cx('px-2 py-2', warn && 'text-warn')} title={warn ?? undefined}>{i.tickValue}</td>
                  <td className="px-2 py-2">{i.pipSize}</td>
                  <td className="px-2 py-2">{i.pipValue}</td>
                  <td className="px-2 py-2 text-muted">{i.baseCurrency} / {i.quoteCurrency}</td>
                  <td className="max-w-[220px] px-2 py-2 text-muted">{i.brokerSymbols.join(', ')}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right">
                    <Button size="sm" variant="ghost" icon="edit" onClick={() => setEdit(i)}>Edit</Button>
                    <Button size="sm" variant="ghost" icon="trash" disabled={used > 0} title={used ? 'Used by trades' : 'Delete'} onClick={() => setDel(i)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && <InstrumentForm inst={edit} onClose={() => setEdit(null)} />}
      <Confirm open={!!del} onClose={() => setDel(null)} title={`Delete ${del?.symbol}?`} message="This specification will be removed." onConfirm={() => del && deleteInstrument(del.id)} />
    </Card>
  );
}

function InstrumentForm({ inst, onClose }: { inst: Instrument; onClose: () => void }) {
  const { ds, saveInstrument } = useApp();
  const isNew = !ds.instruments.some((i) => i.id === inst.id);
  const used = ds.trades.some((t) => t.symbol === inst.symbol);
  const [f, setF] = useState({
    symbol: inst.symbol, displayName: inst.displayName, contractSize: String(inst.contractSize), tickSize: String(inst.tickSize), tickValue: String(inst.tickValue),
    pipSize: String(inst.pipSize), pipValue: String(inst.pipValue), baseCurrency: inst.baseCurrency, quoteCurrency: inst.quoteCurrency, brokerSymbols: inst.brokerSymbols.join(', '),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const nums = ['contractSize', 'tickSize', 'tickValue', 'pipSize', 'pipValue'] as const;
  const submit = async () => {
    const e: Record<string, string> = {};
    const sym = f.symbol.trim().toUpperCase();
    if (!/^[A-Z0-9._-]{1,20}$/.test(sym)) e.symbol = 'Letters, digits, . _ - (max 20).';
    if (isNew && ds.instruments.some((i) => i.symbol === sym)) e.symbol = 'Already exists.';
    const parsed: Record<string, number> = {};
    for (const k of nums) {
      const n = parseFloatSafe(f[k]);
      if (n == null || n <= 0) e[k] = 'Must be > 0';
      else parsed[k] = n;
    }
    if (!/^[A-Z]{3}$/.test(f.quoteCurrency.trim().toUpperCase())) e.quoteCurrency = '3-letter code, e.g. USD';
    setErr(e);
    if (Object.keys(e).length) return;
    const ok = await saveInstrument({
      id: inst.id, symbol: sym, displayName: f.displayName.trim() || sym, baseCurrency: f.baseCurrency.trim().toUpperCase(), quoteCurrency: f.quoteCurrency.trim().toUpperCase(),
      brokerSymbols: [...new Set(f.brokerSymbols.split(',').map((x) => x.trim()).filter(Boolean))],
      contractSize: parsed.contractSize, tickSize: parsed.tickSize, tickValue: parsed.tickValue, pipSize: parsed.pipSize, pipValue: parsed.pipValue,
    });
    if (ok) onClose();
  };
  const label: Record<(typeof nums)[number], string> = { contractSize: 'Contract size (units per lot)', tickSize: 'Tick size', tickValue: 'Tick value per lot (quote ccy)', pipSize: 'Pip / point size', pipValue: 'Pip value per lot (quote ccy)' };
  return (
    <Modal open onClose={onClose} title={isNew ? 'Add instrument' : `Edit ${inst.symbol}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Symbol" error={err.symbol} hint={used ? 'Locked: used by trades' : undefined}>
          <Input value={f.symbol} disabled={used} onChange={(e) => setF({ ...f, symbol: e.target.value })} />
        </Field>
        <Field label="Display name">
          <Input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
        </Field>
        {nums.map((k) => (
          <Field key={k} label={label[k]} error={err[k]}>
            <Input inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </Field>
        ))}
        <Field label="Base currency">
          <Input value={f.baseCurrency} onChange={(e) => setF({ ...f, baseCurrency: e.target.value })} />
        </Field>
        <Field label="Quote currency" error={err.quoteCurrency}>
          <Input value={f.quoteCurrency} onChange={(e) => setF({ ...f, quoteCurrency: e.target.value })} />
        </Field>
        <Field label="Broker symbols (comma-separated)" hint="Names your broker uses, e.g. XAUUSD.m, GOLD — used by imports" className="col-span-2">
          <Input value={f.brokerSymbols} onChange={(e) => setF({ ...f, brokerSymbols: e.target.value })} />
        </Field>
      </div>
      {used && <Notice tone="warn" className="mt-3">Changing contract size recalculates P&L for every existing {inst.symbol} trade (except imported trades, which use the broker's profit).</Notice>}
    </Modal>
  );
}

function DataBackup() {
  const { ds, replaceAll, kind, toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: Dataset; warnings: string[]; name: string } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const stamp = new Date().toISOString().slice(0, 10);
  const fail = (e: Error) => toast(e.message, 'error');
  const exportJson = () => downloadText(`trade-iq-backup-${stamp}.json`, JSON.stringify(makeBackup(ds), null, 2), 'application/json').catch(fail);
  const exportCsv = () => {
    const ms = computeMetrics(ds, ds.settings.baseCurrency);
    downloadText(`trade-iq-trades-${stamp}.csv`, tradesToCsv(ms, new Map(ds.accounts.map((a) => [a.id, a.name])), ds.settings.timezone), 'text/csv').catch(fail);
  };
  const onFile = async (file?: File) => {
    if (!file) return;
    setErrors([]);
    try {
      const json = await readJsonFile(file);
      const r = validateBackup(json);
      if (!r.ok) setErrors(r.errors);
      else setPending({ data: r.data, warnings: r.warnings, name: file.name });
    } catch {
      setErrors(['The file is not valid JSON.']);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title="Export">
        <p className="mb-3 text-xs text-muted">
          {ds.trades.length} trades · {ds.accounts.length} accounts · {ds.cashFlows.length} cash flows · {ds.instruments.length} instruments
        </p>
        <div className="flex flex-wrap gap-2">
          <Button icon="download" onClick={exportJson}>Full backup (JSON)</Button>
          <Button icon="download" onClick={exportCsv} disabled={!ds.trades.length}>All trades (CSV)</Button>
        </div>
        <p className="mt-3 text-[11px] text-dim">The JSON backup contains everything needed to restore. Screenshots are stored separately{kind === 'supabase' ? ' in your Supabase Storage bucket' : ' in this browser'} and are referenced, not embedded.</p>
      </Card>
      <Card title="Restore from backup">
        <Button icon="upload" onClick={() => fileRef.current?.click()}>Choose backup file</Button>
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        {errors.length > 0 && (
          <Notice tone="error" className="mt-3">
            <div className="font-medium">Backup rejected — nothing was changed:</div>
            {errors.map((e) => <div key={e}>{e}</div>)}
          </Notice>
        )}
        {pending && (
          <div className="mt-3 rounded-lg border border-line bg-panel2 p-3 text-xs">
            <div className="font-medium text-ink">{pending.name} is valid</div>
            <div className="mt-1 text-muted">{pending.data.trades.length} trades · {pending.data.accounts.length} accounts · {pending.data.cashFlows.length} cash flows · {pending.data.instruments.length} instruments</div>
            {pending.warnings.map((w) => <div key={w} className="mt-1 text-warn">{w}</div>)}
            <div className="mt-3 flex gap-2">
              <Button variant="danger" onClick={() => setConfirm(true)}>Replace all current data</Button>
              <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            </div>
          </div>
        )}
        <p className="mt-3 text-[11px] text-dim">Restore validates every record first and replaces data in one step{kind === 'supabase' ? ' (a single database transaction)' : ''}. Export a backup of the current data before restoring.</p>
      </Card>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Replace all data?"
        confirmLabel="Replace"
        message={`All ${ds.trades.length} current trades, accounts and settings will be replaced by the backup (${pending?.data.trades.length} trades).`}
        onConfirm={async () => {
          if (pending && (await replaceAll(pending.data))) {
            setPending(null);
            toast(`Restored ${pending.data.trades.length} trades`);
          }
        }}
      />
    </div>
  );
}

function Quality() {
  const { ds, openTrade } = useApp();
  const issues = useMemo(() => dataQuality(ds, computeMetrics(ds, ds.settings.baseCurrency)), [ds]);
  const groups = useMemo(() => {
    const m = new Map<IssueCode, Issue[]>();
    for (const i of issues) m.set(i.code, [...(m.get(i.code) ?? []), i]);
    return [...m.entries()].sort((a, b) => sev(a[1][0].severity) - sev(b[1][0].severity));
  }, [issues]);
  const [open, setOpen] = useState<IssueCode | null>(null);
  const counts = { error: issues.filter((i) => i.severity === 'error').length, warning: issues.filter((i) => i.severity === 'warning').length, info: issues.filter((i) => i.severity === 'info').length };
  return (
    <Card title="Data-quality report" subtitle={`${ds.trades.length} trades checked`} actions={<div className="flex gap-1.5"><Badge tone="neg">{counts.error} errors</Badge><Badge tone="warn">{counts.warning} warnings</Badge><Badge tone="dim">{counts.info} info</Badge></div>}>
      {!groups.length ? (
        <Notice tone="ok">No issues found.</Notice>
      ) : (
        <div className="divide-y divide-line">
          {groups.map(([code, list]) => (
            <div key={code} className="py-2">
              <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen(open === code ? null : code)}>
                <span className="flex items-center gap-2 text-xs">
                  <Badge tone={list[0].severity === 'error' ? 'neg' : list[0].severity === 'warning' ? 'warn' : 'dim'}>{list[0].severity}</Badge>
                  <span className="text-ink">{ISSUE_TITLES[code]}</span>
                </span>
                <span className="num text-xs text-dim">{formatNum(list.length, 0)} {open === code ? '▾' : '▸'}</span>
              </button>
              {open === code && (
                <ul className="mt-2 space-y-1 pl-2">
                  {list.slice(0, 100).map((i, k) => (
                    <li key={k} className="text-[11px] text-muted">
                      {i.tradeId ? <button className="text-left hover:text-ink hover:underline" onClick={() => openTrade(i.tradeId!)}>{i.message}</button> : i.message}
                    </li>
                  ))}
                  {list.length > 100 && <li className="text-[11px] text-dim">…and {list.length - 100} more</li>}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const sev = (s: Issue['severity']) => (s === 'error' ? 0 : s === 'warning' ? 1 : 2);
