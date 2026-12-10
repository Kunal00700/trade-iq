import { useEffect, useMemo, useState } from 'react';
import { formatMoney, formatR } from '../engine/money';
import { EMOTION_LABEL, EMOTIONS, type Emotion } from '../engine/types';
import { useApp } from '../state/AppContext';
import { Button, cx, Field, Input, Modal, Segmented, Select } from '../ui/kit';
import { blankDraft, draftToTrade, nowLocal, previewMetrics, type Draft } from './tradeDraft';

const LAST_KEY = 'trade-iq-quick-last';

/** Mobile-first quick-add: seven required fields, everything else can be completed later. */
export function QuickAdd() {
  const { quickAdd, setQuickAdd, ds, saveTrades } = useApp();
  const tz = ds.settings.timezone;
  const [d, setD] = useState<Draft | null>(null);
  const [entry, setEntry] = useState('');
  const [exit, setExit] = useState('');
  const [size, setSize] = useState('');
  const [openT, setOpenT] = useState('');
  const [closeT, setCloseT] = useState('');
  const [showTimes, setShowTimes] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!quickAdd) return;
    let last: { accountId?: string; symbol?: string } = {};
    try {
      last = JSON.parse(localStorage.getItem(LAST_KEY) || '{}');
    } catch {
      /* ignore */
    }
    const acc = ds.accounts.find((a) => a.id === last.accountId && !a.archived)?.id;
    const sym = ds.instruments.find((i) => i.symbol === last.symbol)?.symbol;
    setD({ ...blankDraft(ds, tz, acc, sym), source: 'quick', needsReview: true });
    setEntry('');
    setExit('');
    setSize('');
    const now = nowLocal(tz);
    setOpenT(now);
    setCloseT(now);
    setShowTimes(false);
    setErrors({});
  }, [quickAdd]); // eslint-disable-line react-hooks/exhaustive-deps

  const full: Draft | null = useMemo(
    () =>
      d && {
        ...d,
        executions: [
          { ...d.executions[0], side: 'entry', price: entry, quantity: size, time: openT },
          { ...d.executions[1], side: 'exit', price: exit, quantity: size, time: closeT },
        ],
      },
    [d, entry, exit, size, openT, closeT],
  );
  const preview = useMemo(() => (full ? previewMetrics(full, ds) : null), [full, ds]);
  if (!quickAdd || !d || !full) return null;
  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  const ccy = ds.accounts.find((a) => a.id === d.accountId)?.currency ?? 'USD';

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!entry) errs.entry = 'Required';
    if (!exit) errs.exit = 'Required';
    if (!size) errs.size = 'Required';
    if (!d.originalStop) errs.originalStop = 'Required';
    const { trade, errors: e2 } = draftToTrade(full, tz);
    if (e2['exec.0.price']) errs.entry = e2['exec.0.price'];
    if (e2['exec.1.price']) errs.exit = e2['exec.1.price'];
    if (e2['exec.0.quantity']) errs.size = e2['exec.0.quantity'];
    if (e2['exec.0.time'] || e2['exec.1.time'] || e2.executions) errs.time = e2['exec.0.time'] || e2['exec.1.time'] || e2.executions || '';
    for (const k of ['accountId', 'symbol', 'originalStop', 'takeProfit']) if (e2[k]) errs[k] = e2[k] as string;
    setErrors(errs);
    if (Object.keys(errs).length || !trade) {
      if (errs.time) setShowTimes(true);
      return;
    }
    const ok = await saveTrades([trade], 'Trade saved — marked “needs review” to complete later');
    if (ok) {
      try {
        localStorage.setItem(LAST_KEY, JSON.stringify({ accountId: d.accountId, symbol: d.symbol }));
      } catch {
        /* ignore */
      }
      setQuickAdd(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => setQuickAdd(false)}
      title="Quick-add trade"
      footer={
        <>
          <div className="mr-auto num text-xs">
            {preview?.netAcct != null ? (
              <span className={preview.netAcct >= 0 ? 'text-pos-text' : 'text-neg-text'}>
                {formatMoney(preview.netAcct, ccy, { sign: true })} · {formatR(preview.rMultiple)}
              </span>
            ) : (
              <span className="text-dim">Net P&L appears here</span>
            )}
          </div>
          <Button variant="ghost" onClick={() => setQuickAdd(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Instrument" error={errors.symbol}>
          <Select value={d.symbol} onChange={(v) => set({ symbol: v })} options={ds.instruments.map((i) => i.symbol)} />
        </Field>
        <Field label="Direction">
          <Segmented value={d.direction} onChange={(v) => set({ direction: v })} className="w-full" options={[{ value: 'long', label: 'Buy', tone: 'pos' }, { value: 'short', label: 'Sell', tone: 'neg' }]} />
        </Field>
        <Field label="Entry price" error={errors.entry}>
          <Input inputMode="decimal" autoFocus value={entry} onChange={(e) => setEntry(e.target.value)} />
        </Field>
        <Field label="Exit price" error={errors.exit}>
          <Input inputMode="decimal" value={exit} onChange={(e) => setExit(e.target.value)} />
        </Field>
        <Field label="Position size (lots)" error={errors.size}>
          <Input inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} />
        </Field>
        <Field label="Stop loss" error={errors.originalStop}>
          <Input inputMode="decimal" value={d.originalStop} onChange={(e) => set({ originalStop: e.target.value })} />
        </Field>
        <Field label="Account" error={errors.accountId} className="col-span-2">
          <Select value={d.accountId} onChange={(v) => set({ accountId: v })} options={ds.accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))} />
        </Field>
      </div>

      <button type="button" className="mt-3 text-xs text-accent hover:underline" onClick={() => setShowTimes((s) => !s)}>
        {showTimes ? 'Hide times' : `Times: now (${tz}) — change`}
      </button>
      {showTimes && (
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field label="Opened" error={errors.time}>
            <Input type="datetime-local" value={openT} onChange={(e) => setOpenT(e.target.value)} />
          </Field>
          <Field label="Closed">
            <Input type="datetime-local" value={closeT} onChange={(e) => setCloseT(e.target.value)} />
          </Field>
        </div>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-dim">Optional</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Setup">
            <Select value={d.setup} onChange={(v) => set({ setup: v })} options={ds.settings.setups} placeholder="—" />
          </Field>
          <Field label="Timeframe">
            <Select value={d.timeframe} onChange={(v) => set({ timeframe: v })} options={ds.settings.timeframes} placeholder="—" />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {EMOTIONS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => set({ emotion: d.emotion === em ? '' : (em as Emotion) })}
              className={cx('h-8 rounded-lg border px-2.5 text-xs', d.emotion === em ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted')}
            >
              {EMOTION_LABEL[em]}
            </button>
          ))}
        </div>
        <Field label="Notes" className="mt-3">
          <Input value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="One line is enough" />
        </Field>
      </div>
    </Modal>
  );
}
