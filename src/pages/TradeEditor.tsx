import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatDuration, formatMoney, formatNum, formatPct, formatPrice, formatR } from '../engine/money';
import { CHECKLIST_ITEMS, EMOTION_LABEL, EMOTIONS, type Bias, type Emotion } from '../engine/types';
import { newId } from '../data/store';
import { useApp } from '../state/AppContext';
import { Icon } from '../ui/icons';
import { Badge, Button, cx, Field, Input, Modal, Notice, Segmented, Select, TextArea } from '../ui/kit';
import { ScreenshotInput } from '../ui/Screenshot';
import { blankDraft, draftToTrade, nowLocal, previewMetrics, tradeToDraft, type Draft, type DraftErrors } from './tradeDraft';

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <fieldset className="mb-5">
      <legend className="mb-2 flex w-full items-baseline justify-between border-b border-line pb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-dim">
        {title}
        {hint && <span className="text-[10px] font-normal normal-case tracking-normal">{hint}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

export function TradeEditor() {
  const { editor, setEditor, ds, saveTrades, deleteScreenshot } = useApp();
  const tz = ds.settings.timezone;
  const [d, setD] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const uploaded = useRef<string[]>([]);
  const original = useRef<{ before: string | null; after: string | null }>({ before: null, after: null });

  useEffect(() => {
    if (!editor) return setD(null);
    const draft = editor.trade ? tradeToDraft(editor.trade, tz, editor.mode === 'duplicate') : blankDraft(ds, tz);
    if (editor.mode === 'duplicate') {
      const t = nowLocal(tz);
      draft.executions = draft.executions.map((e) => ({ ...e, time: t }));
    }
    setD(draft);
    setErrors({});
    uploaded.current = [];
    original.current = { before: draft.screenshotBefore, after: draft.screenshotAfter };
  }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useMemo(() => (d ? previewMetrics(d, ds) : null), [d, ds]);
  if (!editor || !d) return null;

  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const setExec = (i: number, patch: Partial<Draft['executions'][number]>) => set({ executions: d.executions.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  const account = ds.accounts.find((a) => a.id === d.accountId);
  const ccy = account?.currency ?? 'USD';

  const close = async () => {
    // Remove screenshots uploaded in this session that were never saved.
    for (const ref of uploaded.current) await deleteScreenshot(ref);
    setEditor(null);
  };

  const save = async () => {
    const { trade, errors: errs } = draftToTrade(d, tz);
    setErrors(errs);
    if (!trade) return;
    setSaving(true);
    const ok = await saveTrades([{ ...trade, needsReview: false }], editor.mode === 'edit' ? 'Trade updated' : 'Trade saved');
    setSaving(false);
    if (ok) {
      const keep = new Set([trade.screenshotBefore, trade.screenshotAfter]);
      for (const ref of [original.current.before, original.current.after, ...uploaded.current]) if (ref && !keep.has(ref)) await deleteScreenshot(ref);
      uploaded.current = [];
      setEditor(null);
    }
  };

  const errCount = Object.keys(errors).length;
  const instrument = ds.instruments.find((i) => i.symbol === d.symbol);

  return (
    <Modal
      open
      wide
      onClose={close}
      title={editor.mode === 'edit' ? `Edit trade · ${d.symbol}` : editor.mode === 'duplicate' ? 'Duplicate trade' : 'New trade'}
      footer={
        <>
          {errCount > 0 && <span className="mr-auto text-xs text-neg-text">{errCount} field{errCount > 1 ? 's' : ''} need attention</span>}
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save trade'}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
        <div className="min-w-0">
          {d.needsReview && <Notice className="mb-4">Quick-added trade. Saving here marks it as reviewed.</Notice>}
          <Section title="Basics">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Account" error={errors.accountId} className="col-span-2">
                <Select value={d.accountId} onChange={(v) => set({ accountId: v })} options={ds.accounts.filter((a) => !a.archived || a.id === d.accountId).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))} placeholder="Choose…" />
              </Field>
              <Field label="Instrument" error={errors.symbol}>
                <Select value={d.symbol} onChange={(v) => set({ symbol: v })} options={ds.instruments.map((i) => i.symbol)} placeholder="Choose…" />
              </Field>
              <Field label="Direction">
                <Segmented value={d.direction} onChange={(v) => set({ direction: v })} className="w-full" options={[{ value: 'long', label: 'Buy', tone: 'pos' }, { value: 'short', label: 'Sell', tone: 'neg' }]} />
              </Field>
              <Field label="Original stop loss" error={errors.originalStop} hint="Defines 1R">
                <Input inputMode="decimal" value={d.originalStop} onChange={(e) => set({ originalStop: e.target.value })} placeholder="e.g. 3985.50" />
              </Field>
              <Field label="Final stop loss" error={errors.finalStop} hint="If you moved it">
                <Input inputMode="decimal" value={d.finalStop} onChange={(e) => set({ finalStop: e.target.value })} placeholder="Same as original" />
              </Field>
              <Field label="Take profit" error={errors.takeProfit}>
                <Input inputMode="decimal" value={d.takeProfit} onChange={(e) => set({ takeProfit: e.target.value })} />
              </Field>
              <Field label="Trade ID">
                <div className="num flex h-9 items-center truncate rounded-lg border border-line bg-panel2 px-3 text-[11px] text-dim" title={d.id}>
                  {d.externalId ? `#${d.externalId}` : d.id.slice(0, 8)}
                </div>
              </Field>
            </div>
          </Section>

          <Section title="Executions" hint={`Times in ${tz}. Partial closes and scale-ins stay one trade.`}>
            {errors.executions && <Notice tone="error" className="mb-2">{errors.executions}</Notice>}
            <div className="space-y-2">
              {d.executions.map((e, i) => (
                <div key={e.id} className="grid grid-cols-[84px_1fr_1fr] gap-2 rounded-lg border border-line bg-panel2 p-2 sm:grid-cols-[104px_1fr_90px_214px_32px]">
                  <Select value={e.side} onChange={(v) => setExec(i, { side: v as 'entry' | 'exit' })} options={[{ value: 'entry', label: 'Entry' }, { value: 'exit', label: 'Exit' }]} />
                  <Field label={<span className="sr-only">Price</span>} error={errors[`exec.${i}.price`]}>
                    <Input inputMode="decimal" placeholder="Price" value={e.price} onChange={(ev) => setExec(i, { price: ev.target.value })} />
                  </Field>
                  <Field label={<span className="sr-only">Lots</span>} error={errors[`exec.${i}.quantity`]}>
                    <Input inputMode="decimal" placeholder="Lots" value={e.quantity} onChange={(ev) => setExec(i, { quantity: ev.target.value })} />
                  </Field>
                  <Field label={<span className="sr-only">Time</span>} error={errors[`exec.${i}.time`]} className="col-span-2 sm:col-span-1">
                    <Input type="datetime-local" value={e.time} onChange={(ev) => setExec(i, { time: ev.target.value })} />
                  </Field>
                  <button
                    type="button"
                    className="grid h-9 w-8 place-items-center rounded-lg text-dim hover:bg-hover hover:text-neg-text disabled:opacity-30"
                    onClick={() => set({ executions: d.executions.filter((_, k) => k !== i) })}
                    disabled={d.executions.length <= 1}
                    aria-label="Remove execution"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" icon="plus" onClick={() => set({ executions: [...d.executions, { id: newId(), side: 'entry', price: '', quantity: '', time: nowLocal(tz) }] })}>
                Add entry (scale-in)
              </Button>
              <Button size="sm" icon="plus" onClick={() => set({ executions: [...d.executions, { id: newId(), side: 'exit', price: '', quantity: '', time: nowLocal(tz) }] })}>
                Add exit (partial close)
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-dim">Leave out exits to save the trade as open. It counts in statistics only once exits equal entries.</p>
          </Section>

          <Section title={`Costs (${ccy})`} hint="Net P&L subtracts all of these">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Commission" error={errors.commission}>
                <Input inputMode="decimal" value={d.commission} onChange={(e) => set({ commission: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Swap" error={errors.swap} hint="Negative = paid">
                <Input inputMode="decimal" value={d.swap} onChange={(e) => set({ swap: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Fees" error={errors.fees}>
                <Input inputMode="decimal" value={d.fees} onChange={(e) => set({ fees: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Slippage cost" error={errors.slippage} hint="Only if not in fill prices">
                <Input inputMode="decimal" value={d.slippage} onChange={(e) => set({ slippage: e.target.value })} placeholder="0" />
              </Field>
            </div>
            {d.brokerProfit !== '' && (
              <Field label={`Broker-reported gross P&L (${ccy})`} error={errors.brokerProfit} hint="From import. Used instead of the calculated gross P&L. Clear it to use the calculation." className="mt-3">
                <Input inputMode="decimal" value={d.brokerProfit} onChange={(e) => set({ brokerProfit: e.target.value })} />
              </Field>
            )}
          </Section>

          <Section title="Excursions (MAE / MFE)" hint="Worst and best price while the trade was open">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Worst price reached (MAE)" error={errors.maePrice}>
                <Input inputMode="decimal" value={d.maePrice} onChange={(e) => set({ maePrice: e.target.value })} />
              </Field>
              <Field label="Best price reached (MFE)" error={errors.mfePrice}>
                <Input inputMode="decimal" value={d.mfePrice} onChange={(e) => set({ mfePrice: e.target.value })} />
              </Field>
            </div>
          </Section>

          <Section title="Trading context">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Setup">
                <Input list="setup-list" value={d.setup} onChange={(e) => set({ setup: e.target.value })} placeholder="Choose or type" />
                <datalist id="setup-list">
                  {ds.settings.setups.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </Field>
              <Field label="Timeframe">
                <Select value={d.timeframe} onChange={(v) => set({ timeframe: v })} options={ds.settings.timeframes} placeholder="—" />
              </Field>
              <Field label="HTF bias" className="col-span-2 sm:col-span-1">
                <Segmented<Bias | ''>
                  value={d.htfBias}
                  onChange={(v) => set({ htfBias: v })}
                  className="w-full"
                  options={[{ value: 'bullish', label: 'Bull' }, { value: 'bearish', label: 'Bear' }, { value: 'neutral', label: 'Neutral' }, { value: '', label: '—' }]}
                />
              </Field>
            </div>
            <Field label="Entry reason" className="mt-3">
              <TextArea rows={2} value={d.entryReason} onChange={(e) => set({ entryReason: e.target.value })} placeholder="Why did you take this trade?" />
            </Field>
            <Field label="Trade notes" className="mt-3">
              <TextArea rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </Section>

          <Section title="Psychology">
            <Field label="Emotion before the trade">
              <div className="flex flex-wrap gap-1.5">
                {EMOTIONS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => set({ emotion: d.emotion === em ? '' : (em as Emotion) })}
                    className={cx('h-8 rounded-lg border px-3 text-xs', d.emotion === em ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted hover:text-ink')}
                  >
                    {EMOTION_LABEL[em]}
                  </button>
                ))}
              </div>
            </Field>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="Confidence (1–5)">
                <Segmented value={d.confidence} onChange={(v) => set({ confidence: v === d.confidence ? '' : v })} className="w-full" options={['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v }))} />
              </Field>
              <Field label="Followed trading plan?">
                <Segmented value={d.followedPlan} onChange={(v) => set({ followedPlan: v })} className="w-full" options={[{ value: 'yes', label: 'Yes', tone: 'pos' }, { value: 'no', label: 'No', tone: 'neg' }, { value: '', label: '—' }]} />
              </Field>
            </div>
            <Field label="Post-trade reflection" className="mt-3">
              <TextArea rows={2} value={d.reflection} onChange={(e) => set({ reflection: e.target.value })} placeholder="What did you do well? What would you change?" />
            </Field>
          </Section>

          <Section title="Pre-trade checklist" hint={d.checklist.savedAt ? `Saved ${new Date(d.checklist.savedAt).toLocaleString()}` : 'Timestamped when first saved'}>
            <label className="mb-2 flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={d.checklistOn} onChange={(e) => set({ checklistOn: e.target.checked })} className="h-4 w-4 accent-[#338ced]" />
              Record a checklist for this trade
            </label>
            {d.checklistOn && (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {CHECKLIST_ITEMS.map((it) => (
                  <label key={it.key} className="flex items-center gap-2 rounded-lg border border-line bg-panel2 px-3 py-2 text-xs text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-[#2bb85b]" checked={d.checklist[it.key]} onChange={(e) => set({ checklist: { ...d.checklist, [it.key]: e.target.checked } })} />
                    {it.label}
                  </label>
                ))}
              </div>
            )}
            <p className="mt-2 text-[11px] text-dim">Tip: open this form when you enter — save the trade open with its checklist, then add the exit later. The checklist keeps its original timestamp.</p>
          </Section>

          <Section title="Screenshots" hint="PNG / JPEG / WebP, compressed before upload">
            <div className="grid grid-cols-2 gap-3">
              <ScreenshotInput tradeId={d.id} kind="before" value={d.screenshotBefore} onChange={(ref, up) => { if (up) uploaded.current.push(up); set({ screenshotBefore: ref }); }} />
              <ScreenshotInput tradeId={d.id} kind="after" value={d.screenshotAfter} onChange={(ref, up) => { if (up) uploaded.current.push(up); set({ screenshotAfter: ref }); }} />
            </div>
          </Section>
        </div>

        {/* Live calculations */}
        <aside className="order-first lg:order-none">
          <div className="rounded-xl border border-line bg-panel2 p-3 lg:sticky lg:top-0">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-dim">Calculated</span>
              {preview && <Badge tone={preview.status === 'closed' ? 'neutral' : preview.status === 'open' ? 'accent' : 'neg'}>{preview.status}</Badge>}
            </div>
            {!preview ? (
              <p className="text-xs text-dim">Enter at least one execution with price and size.</p>
            ) : (
              <dl className="num grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs lg:grid-cols-1">
                <Calc k="Avg entry" v={formatPrice(preview.exec.avgEntry)} />
                <Calc k="Avg exit" v={formatPrice(preview.exec.avgExit)} />
                <Calc k="Gross P&L" v={formatMoney(preview.grossAcct, ccy, { sign: true })} tone={preview.grossAcct} />
                <Calc k="Costs" v={formatMoney(-preview.costsAcct, ccy)} />
                <Calc k="Net P&L" v={formatMoney(preview.netAcct, ccy, { sign: true })} tone={preview.netAcct} strong />
                <Calc k="Planned risk" v={formatMoney(preview.plannedRiskAcct, ccy)} />
                <Calc k="Actual risk" v={formatMoney(preview.actualRiskAcct, ccy)} warn={preview.riskIncreased} />
                <Calc k="R-multiple" v={formatR(preview.rMultiple)} tone={preview.rMultiple} strong />
                <Calc k="Planned RR" v={preview.plannedRR != null ? `1 : ${formatNum(preview.plannedRR)}` : '—'} />
                <Calc k="Achieved RR" v={preview.achievedRR != null ? formatNum(preview.achievedRR) : '—'} />
                <Calc k="Holding" v={formatDuration(preview.holdingMinutes)} />
                <Calc k="Session" v={preview.session} />
              </dl>
            )}
            {preview?.riskIncreased && <p className="mt-2 text-[11px] text-warn">Final stop is further than the original — risk increased after entry.</p>}
            {account && preview?.plannedRiskAcct != null && account.startingBalance > 0 && (
              <p className="mt-2 text-[11px] text-dim">≈ {formatPct(preview.plannedRiskAcct / account.startingBalance, 2)} of starting balance (exact risk % uses the balance at entry).</p>
            )}
            {!instrument && d.symbol && <p className="mt-2 text-[11px] text-neg-text">No specification for {d.symbol}.</p>}
          </div>
        </aside>
      </div>
    </Modal>
  );
}

function Calc({ k, v, tone, strong, warn }: { k: string; v: string; tone?: number | null; strong?: boolean; warn?: boolean }) {
  const color = warn ? 'text-warn' : tone == null || Math.abs(tone) < 1e-9 ? 'text-ink' : tone > 0 ? 'text-pos-text' : 'text-neg-text';
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-dim">{k}</dt>
      <dd className={cx(color, strong && 'font-semibold')}>{v}</dd>
    </div>
  );
}
