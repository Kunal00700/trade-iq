import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BIAS_LABEL } from '../engine/groups';
import { computeMetrics } from '../engine/index';
import { formatDuration, formatMoney, formatNum, formatPct, formatPrice, formatR } from '../engine/money';
import { formatDateTime, WEEKDAYS } from '../engine/time';
import { CHECKLIST_ITEMS, EMOTION_LABEL } from '../engine/types';
import { useApp } from '../state/AppContext';
import { Icon } from '../ui/icons';
import { Badge, Button, Confirm, cx, Money, Notice, RVal } from '../ui/kit';
import { ScreenshotView } from '../ui/Screenshot';

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-dim">{title}</h4>
      {children}
    </section>
  );
}

function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="num grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-line bg-panel2 p-3 text-xs">
      {items.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2">
          <dt className="text-dim">{k}</dt>
          <dd className="text-right text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TradeDetail() {
  const { detailId, openTrade, ds, setEditor, deleteTrade } = useApp();
  const [confirm, setConfirm] = useState(false);
  const { editor } = useApp();
  useEffect(() => {
    if (!detailId) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !editor && !confirm && openTrade(null);
    const onHash = () => openTrade(null);
    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', onHash);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('hashchange', onHash);
    };
  }, [detailId, editor, confirm, openTrade]);
  const m = useMemo(() => {
    if (!detailId) return null;
    const t = ds.trades.find((x) => x.id === detailId);
    if (!t) return null;
    const acc = ds.accounts.find((a) => a.id === t.accountId);
    return computeMetrics(ds, acc?.currency ?? ds.settings.baseCurrency).find((x) => x.id === detailId) ?? null;
  }, [detailId, ds]);
  if (!detailId || !m) return null;
  const t = m.trade;
  const tz = ds.settings.timezone;
  const ccy = m.accountCurrency;
  const acc = ds.accounts.find((a) => a.id === t.accountId);
  const checked = t.checklist ? CHECKLIST_ITEMS.filter((i) => t.checklist![i.key]).length : 0;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && openTrade(null)}>
      <aside className="flex h-full w-full max-w-xl flex-col border-l border-line bg-panel shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{t.symbol}</h2>
              <Badge tone={t.direction === 'long' ? 'pos' : 'neg'}>{t.direction === 'long' ? 'BUY' : 'SELL'}</Badge>
              <Badge tone={m.status === 'open' ? 'accent' : m.status === 'invalid' ? 'neg' : 'neutral'}>{m.status}</Badge>
              {m.outcome && <Badge tone={m.outcome === 'win' ? 'pos' : m.outcome === 'loss' ? 'neg' : 'neutral'}>{m.outcome}</Badge>}
              {t.needsReview && <Badge tone="warn">Needs review</Badge>}
            </div>
            <p className="mt-1 text-xs text-dim">
              {acc?.name} · {formatDateTime(m.openedAt, tz)} {m.closedAt ? `→ ${formatDateTime(m.closedAt, tz)}` : ''}
            </p>
          </div>
          <button onClick={() => openTrade(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover" aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="mb-4 grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-line bg-panel2 p-3">
              <div className="text-[10px] uppercase tracking-wide text-dim">Net P&L</div>
              <Money value={m.netAcct} ccy={ccy} className="text-lg font-semibold" />
            </div>
            <div className="rounded-lg border border-line bg-panel2 p-3">
              <div className="text-[10px] uppercase tracking-wide text-dim">R-multiple</div>
              <RVal value={m.rMultiple} className="text-lg font-semibold" />
            </div>
            <div className="rounded-lg border border-line bg-panel2 p-3">
              <div className="text-[10px] uppercase tracking-wide text-dim">Risk</div>
              <div className="num text-lg font-semibold">{formatPct(m.riskPct, 2)}</div>
            </div>
          </div>
          {m.errors.length > 0 && (
            <Notice tone="error" className="mb-4">
              {m.errors.map((e) => (
                <div key={e}>{e}</div>
              ))}
            </Notice>
          )}
          {m.status === 'open' && m.openRealized != null && (
            <Notice className="mb-4">Partially closed: {formatMoney(m.openRealized, ccy, { sign: true })} realized so far. Counted in statistics once fully closed.</Notice>
          )}

          <Block title={`Executions (${t.executions.length})`}>
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="num w-full text-xs">
                <thead className="bg-panel2 text-dim">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-medium">Side</th>
                    <th className="px-3 py-1.5 text-right font-medium">Price</th>
                    <th className="px-3 py-1.5 text-right font-medium">Lots</th>
                    <th className="px-3 py-1.5 text-right font-medium">Time ({tz})</th>
                  </tr>
                </thead>
                <tbody>
                  {t.executions.map((e) => (
                    <tr key={e.id} className="border-t border-line">
                      <td className="px-3 py-1.5 capitalize text-muted">{e.side}</td>
                      <td className="px-3 py-1.5 text-right">{formatPrice(e.price)}</td>
                      <td className="px-3 py-1.5 text-right">{e.quantity}</td>
                      <td className="px-3 py-1.5 text-right text-muted">{formatDateTime(e.executedAt, tz)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Block>

          <Block title="Result & risk">
            <KV
              items={[
                ['Avg entry', formatPrice(m.exec.avgEntry)],
                ['Avg exit', formatPrice(m.exec.avgExit)],
                ['Gross P&L', <span key="g">{formatMoney(m.grossAcct, ccy, { sign: true })}{m.grossSource === 'broker' && <span className="ml-1 text-dim">(broker)</span>}</span>],
                ['Commission', formatMoney(-Math.abs(t.commission), ccy)],
                ['Swap', formatMoney(t.swap, ccy, { sign: true })],
                ['Fees + slippage', formatMoney(-(Math.abs(t.fees) + Math.abs(t.slippage)), ccy)],
                ['Net P&L', <Money key="n" value={m.netAcct} ccy={ccy} />],
                ['Planned risk', formatMoney(m.plannedRiskAcct, ccy)],
                ['Actual risk', <span key="a" className={m.riskIncreased ? 'text-warn' : ''}>{formatMoney(m.actualRiskAcct, ccy)}</span>],
                ['Risk % at entry', formatPct(m.riskPct, 2)],
                ['Original / final SL', `${formatPrice(t.originalStop)} / ${formatPrice(t.finalStop)}`],
                ['Take profit', formatPrice(t.takeProfit)],
                ['Planned RR', m.plannedRR != null ? `1 : ${formatNum(m.plannedRR)}` : '—'],
                ['Achieved RR', formatNum(m.achievedRR)],
                ['MAE', m.maeR != null ? `${formatR(-m.maeR)} (${formatPrice(t.maePrice)})` : '—'],
                ['MFE', m.mfeR != null ? `${formatR(m.mfeR)} (${formatPrice(t.mfePrice)})` : '—'],
                ['Holding time', formatDuration(m.holdingMinutes)],
                ['Session / day / hour', `${m.session} · ${WEEKDAYS[m.weekday]} · ${String(m.hour).padStart(2, '0')}:00`],
              ]}
            />
            {m.riskIncreased && <p className="mt-1.5 text-[11px] text-warn">Stop moved further away after entry — actual risk is higher than planned.</p>}
          </Block>

          <Block title="Context">
            <KV
              items={[
                ['Setup', t.setup || '—'],
                ['Timeframe', t.timeframe || '—'],
                ['HTF bias', t.htfBias ? `${t.htfBias} · ${BIAS_LABEL[m.biasAlignment]}` : '—'],
                ['Source', `${t.source}${t.externalId ? ` · #${t.externalId}` : ''}`],
              ]}
            />
            {t.entryReason && <p className="mt-2 rounded-lg border border-line bg-panel2 p-3 text-xs leading-relaxed text-muted"><span className="text-dim">Entry reason: </span>{t.entryReason}</p>}
            {t.notes && <p className="mt-2 rounded-lg border border-line bg-panel2 p-3 text-xs leading-relaxed text-muted"><span className="text-dim">Notes: </span>{t.notes}</p>}
          </Block>

          <Block title="Psychology">
            <KV
              items={[
                ['Emotion', t.emotion ? EMOTION_LABEL[t.emotion] : '—'],
                ['Confidence', t.confidence ? `${t.confidence} / 5` : '—'],
                ['Followed plan', t.followedPlan == null ? '—' : t.followedPlan ? 'Yes' : 'No'],
              ]}
            />
            {t.reflection && <p className="mt-2 rounded-lg border border-line bg-panel2 p-3 text-xs leading-relaxed text-muted"><span className="text-dim">Reflection: </span>{t.reflection}</p>}
          </Block>

          <Block title={t.checklist ? `Pre-trade checklist · ${checked}/${CHECKLIST_ITEMS.length}` : 'Pre-trade checklist'}>
            {t.checklist ? (
              <>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {CHECKLIST_ITEMS.map((i) => (
                    <div key={i.key} className="flex items-center gap-2 text-xs">
                      <span className={cx('grid h-4 w-4 place-items-center rounded', t.checklist![i.key] ? 'bg-pos/20 text-pos-text' : 'bg-neg/20 text-neg-text')}>
                        <Icon name={t.checklist![i.key] ? 'check' : 'x'} size={11} strokeWidth={2.5} />
                      </span>
                      <span className={t.checklist![i.key] ? 'text-ink' : 'text-muted'}>{i.label}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-dim">
                  Saved {formatDateTime(t.checklist.savedAt, tz)}
                  {t.checklist.savedAt && m.openedAt && (t.checklist.savedAt <= m.openedAt ? ' · before entry' : ' · after entry')} · Outcome: {m.outcome ?? m.status}
                  {m.rMultiple != null ? ` (${formatR(m.rMultiple)})` : ''}
                </p>
              </>
            ) : (
              <p className="text-xs text-dim">No checklist recorded.</p>
            )}
          </Block>

          <Block title="Screenshots">
            <div className="grid grid-cols-2 gap-2">
              <ScreenshotView refId={t.screenshotBefore} label="Before" />
              <ScreenshotView refId={t.screenshotAfter} label="After" />
            </div>
          </Block>
        </div>
        <footer className="flex flex-wrap gap-2 border-t border-line px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <Button variant="primary" icon="edit" onClick={() => setEditor({ mode: 'edit', trade: t })}>
            {t.needsReview ? 'Complete details' : 'Edit'}
          </Button>
          <Button icon="copy" onClick={() => setEditor({ mode: 'duplicate', trade: t })}>
            Duplicate
          </Button>
          <Button variant="danger" icon="trash" className="ml-auto" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </footer>
      </aside>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this trade?"
        message={`${t.symbol} ${t.direction} with ${t.executions.length} execution(s) and its screenshots will be permanently deleted. This cannot be undone.`}
        onConfirm={async () => {
          await deleteTrade(t.id);
          openTrade(null);
        }}
      />
    </div>
  );
}
