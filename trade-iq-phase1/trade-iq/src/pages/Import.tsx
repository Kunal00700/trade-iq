import { useMemo, useRef, useState } from 'react';
import { autoMap, buildExistingIndex, extractFields, IMPORT_FIELDS, validateRows, type ImportField, type ImportOptions, type Mapping, type ParsedRow, type RowFields } from '../engine/import/mapping';
import { detectTable, type DateFormat } from '../engine/import/parse';
import { resolveSymbol } from '../engine/instruments';
import type { Trade } from '../engine/types';
import { readTable } from '../data/files';
import { newId } from '../data/store';
import { useApp } from '../state/AppContext';
import { navigate } from '../state/router';
import { Icon } from '../ui/icons';
import { Badge, Button, Card, Confirm, cx, Field, Input, Modal, Notice, PageHeader, Segmented, Select } from '../ui/kit';

type Step = 'upload' | 'map' | 'review' | 'done';

export function ImportPage() {
  const { ds, saveTrades, saveInstrument, toast } = useApp();
  const [step, setStep] = useState<Step>('upload');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [data, setData] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Mapping>({});
  const [opts, setOpts] = useState<ImportOptions>({ preset: 'mt5', dateFormat: 'YMD', utcOffsetHours: 2, accountId: ds.accounts.find((a) => !a.archived)?.id ?? '' });
  const [fields, setFields] = useState<RowFields[]>([]);
  const [include, setInclude] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const existing = useMemo(() => buildExistingIndex(ds.trades), [ds.trades]);
  const rows: ParsedRow[] = useMemo(() => {
    const r = validateRows(fields, opts, ds.instruments, existing);
    return r.map((row, i) => (include[i] === undefined ? row : { ...row, include: include[i] && !!row.trade }));
  }, [fields, opts, ds.instruments, existing, include]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const raw = await readTable(file);
      const t = detectTable(raw);
      if (t.headerIndex === -1 || !t.data.length) throw new Error('No table with trade rows was found in this file.');
      setFileName(file.name);
      setHeaders(t.headers);
      setData(t.data);
      setMapping(autoMap(t.headers));
      setStep('map');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const missingRequired = IMPORT_FIELDS.filter((f) => f.required && mapping[f.key] === undefined);
  const toReview = () => {
    setFields(data.map((r) => extractFields(r, mapping)));
    setInclude({});
    setStep('review');
  };

  const counts = useMemo(() => {
    const c = { ok: 0, warning: 0, error: 0, duplicate: 0, skipped: 0, included: 0 };
    for (const r of rows) {
      c[r.status]++;
      if (r.include) c.included++;
    }
    return c;
  }, [rows]);

  const unknownSymbols = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of fields) if (f.symbol && !resolveSymbol(f.symbol, ds.instruments)) m.set(f.symbol, (m.get(f.symbol) ?? 0) + 1);
    return [...m.entries()];
  }, [fields, ds.instruments]);

  const mapSymbol = async (raw: string, symbol: string) => {
    const inst = ds.instruments.find((i) => i.symbol === symbol);
    if (!inst) return;
    await saveInstrument({ ...inst, brokerSymbols: [...new Set([...inst.brokerSymbols, raw])] });
  };

  const doImport = async () => {
    const now = new Date().toISOString();
    const trades: Trade[] = rows
      .filter((r) => r.include && r.trade)
      .map((r) => ({ ...(r.trade as Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>), id: newId(), executions: r.trade!.executions.map((e) => ({ ...e, id: newId() })), createdAt: now, updatedAt: now }));
    setBusy(true);
    const ok = await saveTrades(trades);
    setBusy(false);
    if (ok) {
      setResult({ imported: trades.length, skipped: rows.length - trades.length });
      setStep('done');
    }
  };

  const sample = (col: number | undefined) => (col === undefined ? '' : data.slice(0, 3).map((r) => r[col]).filter(Boolean).join(' · '));

  return (
    <div>
      <PageHeader
        title="Import trades"
        subtitle="MT5 history report or any CSV — map columns, check every row, then confirm. Nothing is imported silently."
        actions={<Button variant="ghost" icon="chevronLeft" onClick={() => navigate('journal')}>Journal</Button>}
      />
      <ol className="mb-4 flex flex-wrap gap-2 text-xs">
        {(['upload', 'map', 'review', 'done'] as Step[]).map((s, i) => (
          <li key={s} className={cx('flex items-center gap-1.5 rounded-full border px-2.5 py-1', step === s ? 'border-accent text-ink' : 'border-line text-dim')}>
            <span className="num">{i + 1}</span> {['Upload', 'Map columns', 'Review & fix', 'Done'][i]}
          </li>
        ))}
      </ol>

      {step === 'upload' && (
        <div className="grid gap-3 lg:grid-cols-[1fr_340px]">
          <Card title="Upload file">
            <button
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                onFile(e.dataTransfer.files[0]);
              }}
              className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-line2 px-6 py-12 text-center hover:border-accent"
              disabled={busy}
            >
              <Icon name="upload" size={22} className="mb-2 text-muted" />
              <span className="text-sm text-ink">{busy ? 'Reading…' : 'Choose or drop a .csv or .xlsx file'}</span>
              <span className="mt-1 text-xs text-dim">MT5 report (XML/Excel) or CSV export</span>
            </button>
            <input ref={fileRef} type="file" accept=".csv,.txt,.xlsx,.xls" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            {!ds.accounts.length && <Notice tone="warn" className="mt-3">Create an account first (Accounts page) — imported trades need one.</Notice>}
          </Card>
          <Card title="How to export from MT5">
            <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-muted">
              <li>Desktop MT5 → <b className="text-ink">Toolbox → History</b> tab.</li>
              <li>Right-click → choose the period (e.g. <i>All History</i>) and select <b className="text-ink">Positions</b> view.</li>
              <li>Right-click → <b className="text-ink">Report → Open XML</b> (Excel). Save the file.</li>
              <li>Upload it here. The Positions table is found automatically.</li>
            </ol>
            <p className="mt-3 text-[11px] text-dim">MT5 shows times in broker server time (often UTC+2, or UTC+3 in summer) and the stop loss it shows is the last one. You set the offset in the next step; trailed stops are flagged.</p>
          </Card>
        </div>
      )}

      {step === 'map' && (
        <div className="space-y-3">
          <Card title={`Settings for ${fileName}`} subtitle={`${data.length} data rows found`}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Format">
                <Segmented value={opts.preset} onChange={(v) => setOpts({ ...opts, preset: v })} className="w-full" options={[{ value: 'mt5', label: 'MT5' }, { value: 'generic', label: 'Generic CSV' }]} />
              </Field>
              <Field label="Import into account">
                <Select value={opts.accountId} onChange={(v) => setOpts({ ...opts, accountId: v })} options={ds.accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))} placeholder="Choose…" />
              </Field>
              <Field label="File time zone (UTC offset, hours)" hint="Broker server time. Most MT5 brokers: +2 winter, +3 summer.">
                <Input type="number" step="0.5" min={-12} max={14} value={opts.utcOffsetHours} onChange={(e) => setOpts({ ...opts, utcOffsetHours: Number(e.target.value) })} />
              </Field>
              <Field label="Date order" hint="For dates like 03/04/2026">
                <Select value={opts.dateFormat} onChange={(v) => setOpts({ ...opts, dateFormat: v as DateFormat })} options={[{ value: 'YMD', label: 'Year-month-day' }, { value: 'DMY', label: 'Day/month/year' }, { value: 'MDY', label: 'Month/day/year' }]} />
              </Field>
            </div>
          </Card>
          <Card title="Map columns" subtitle="Detected automatically — check each one. Sample values from your file are shown.">
            <div className="grid gap-2 md:grid-cols-2">
              {IMPORT_FIELDS.map((f) => (
                <div key={f.key} className="grid grid-cols-[150px_1fr] items-center gap-2">
                  <span className="text-xs text-muted">
                    {f.label}
                    {f.required && <span className="text-neg-text"> *</span>}
                  </span>
                  <div className="min-w-0">
                    <Select
                      value={mapping[f.key] === undefined ? '' : String(mapping[f.key])}
                      onChange={(v) => setMapping({ ...mapping, [f.key]: v === '' ? undefined : Number(v) })}
                      options={headers.map((h, i) => ({ value: String(i), label: h }))}
                      placeholder="— not in file —"
                    />
                    <div className="num mt-0.5 truncate text-[10px] text-dim">{sample(mapping[f.key])}</div>
                  </div>
                </div>
              ))}
            </div>
            {missingRequired.length > 0 && <Notice tone="warn" className="mt-3">Map the required columns: {missingRequired.map((f) => f.label).join(', ')}.</Notice>}
            <div className="mt-4 flex justify-between">
              <Button variant="ghost" onClick={() => setStep('upload')}>Back</Button>
              <Button variant="primary" onClick={toReview} disabled={missingRequired.length > 0 || !opts.accountId}>
                Validate rows
              </Button>
            </div>
          </Card>
        </div>
      )}

      {step === 'review' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Badge tone="pos">{counts.ok} ready</Badge>
            <Badge tone="warn">{counts.warning} with warnings</Badge>
            <Badge tone="neg">{counts.error} errors</Badge>
            <Badge tone="dim">{counts.duplicate} duplicates</Badge>
            <Badge tone="dim">{counts.skipped} non-trade rows</Badge>
          </div>
          {unknownSymbols.length > 0 && (
            <Card title="Unknown symbols" subtitle="Map a broker symbol to an instrument once — it is remembered for future imports.">
              <div className="space-y-2">
                {unknownSymbols.map(([raw, n]) => (
                  <div key={raw} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="num w-28 font-medium text-ink">{raw}</span>
                    <span className="text-dim">{n} rows →</span>
                    <Select className="w-44" value="" onChange={(v) => v && mapSymbol(raw, v)} options={ds.instruments.map((i) => i.symbol)} placeholder="Map to…" />
                    <span className="text-dim">or add it under Settings → Instruments</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <Card pad={false}>
            <div className="max-h-[60vh] overflow-auto">
              <table className="num w-full text-xs [&_td]:whitespace-nowrap [&_td:nth-child(10)]:whitespace-normal">
                <thead className="sticky top-0 z-10 bg-panel2 text-[11px] text-dim">
                  <tr>
                    <th className="px-2 py-2 text-left">Use</th>
                    <th className="px-2 py-2 text-left">#</th>
                    <th className="px-2 py-2 text-left">Status</th>
                    <th className="px-2 py-2 text-left">Symbol</th>
                    <th className="px-2 py-2 text-left">Side</th>
                    <th className="px-2 py-2 text-right">Lots</th>
                    <th className="px-2 py-2 text-right">Entry</th>
                    <th className="px-2 py-2 text-right">Exit</th>
                    <th className="px-2 py-2 text-left">Open (UTC)</th>
                    <th className="px-2 py-2 text-left">Messages</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={cx('border-t border-line align-top', !r.include && 'opacity-60')}>
                      <td className="px-2 py-1.5">
                        <input type="checkbox" className="h-4 w-4 accent-[#338ced]" disabled={!r.trade} checked={r.include} onChange={(e) => setInclude({ ...include, [i]: e.target.checked })} aria-label={`Include row ${r.rowNumber}`} />
                      </td>
                      <td className="px-2 py-1.5 text-dim">{r.rowNumber}</td>
                      <td className="px-2 py-1.5">
                        <Badge tone={r.status === 'ok' ? 'pos' : r.status === 'warning' ? 'warn' : r.status === 'error' ? 'neg' : 'dim'}>{r.status}</Badge>
                      </td>
                      <td className="px-2 py-1.5">{r.trade?.symbol ?? r.fields.symbol}</td>
                      <td className="px-2 py-1.5">{r.fields.direction}</td>
                      <td className="px-2 py-1.5 text-right">{r.fields.volume}</td>
                      <td className="px-2 py-1.5 text-right">{r.fields.entryPrice}</td>
                      <td className="px-2 py-1.5 text-right">{r.fields.exitPrice}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-muted">{r.trade ? r.trade.executions[0].executedAt.slice(0, 16).replace('T', ' ') : r.fields.openTime}</td>
                      <td className="min-w-[220px] px-2 py-1.5 text-[11px] text-muted">{r.messages.join(' ')}</td>
                      <td className="px-2 py-1.5">
                        {r.status !== 'skipped' && (
                          <button className="text-accent hover:underline" onClick={() => setEditing(i)}>
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep('map')}>Back to mapping</Button>
            <div className="flex items-center gap-3">
              <span className="text-xs text-dim">Errors and duplicates are excluded unless you fix or tick them.</span>
              <Button variant="primary" onClick={() => setConfirm(true)} disabled={!counts.included || busy}>
                Import {counts.included} trades
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <Card title="Import complete">
          <p className="text-sm text-ink">{result.imported} trades imported into {ds.accounts.find((a) => a.id === opts.accountId)?.name}.</p>
          <p className="mt-1 text-xs text-dim">{result.skipped} rows were not imported. Imported trades are marked “Needs review” so you can add setup, emotion and checklist.</p>
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={() => navigate('journal')}>Open journal</Button>
            <Button onClick={() => { setStep('upload'); setResult(null); }}>Import another file</Button>
          </div>
        </Card>
      )}

      <RowEditor
        open={editing !== null}
        fields={editing !== null ? fields[editing] : null}
        messages={editing !== null ? rows[editing]?.messages ?? [] : []}
        onClose={() => setEditing(null)}
        onSave={(f) => {
          if (editing === null) return;
          setFields(fields.map((x, i) => (i === editing ? f : x)));
          const { [editing]: _drop, ...rest } = include; // re-evaluate inclusion after a fix
          void _drop;
          setInclude(rest);
          setEditing(null);
        }}
      />
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Import ${counts.included} trades?`}
        confirmLabel="Import"
        message={`${counts.included} trades will be added to ${ds.accounts.find((a) => a.id === opts.accountId)?.name ?? 'the account'}. ${rows.length - counts.included} rows will be left out (${counts.error} errors, ${counts.duplicate} duplicates, ${counts.skipped} non-trade rows, the rest unticked).`}
        onConfirm={doImport}
      />
    </div>
  );
}

function RowEditor({ open, fields, messages, onClose, onSave }: { open: boolean; fields: RowFields | null; messages: string[]; onClose: () => void; onSave: (f: RowFields) => void }) {
  const [f, setF] = useState<RowFields | null>(null);
  if (open && fields && f === null) setF(fields);
  if (!open && f !== null) setF(null);
  if (!open || !f) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title="Correct row"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onSave(f)}>Apply & re-validate</Button>
        </>
      }
    >
      {messages.length > 0 && <Notice tone="warn" className="mb-3">{messages.join(' ')}</Notice>}
      <div className="grid grid-cols-2 gap-3">
        {IMPORT_FIELDS.map((x) => (
          <Field key={x.key} label={x.label}>
            <Input value={f[x.key as ImportField]} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} />
          </Field>
        ))}
      </div>
    </Modal>
  );
}
