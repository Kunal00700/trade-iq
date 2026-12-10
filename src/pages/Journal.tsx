import { useMemo, useState } from 'react';
import { tradesToCsv } from '../engine/backup';
import { formatMoney, formatPrice, formatR } from '../engine/money';
import { formatDateKey, formatDateTime } from '../engine/time';
import type { TradeMetrics } from '../engine/trade';
import { EMOTION_LABEL } from '../engine/types';
import { downloadText } from '../data/files';
import { useApp } from '../state/AppContext';
import { navigate, useRoute } from '../state/router';
import { useAnalytics } from '../state/useAnalytics';
import { FilterBar } from '../ui/FilterBar';
import { Icon } from '../ui/icons';
import { Badge, Button, Confirm, cx, Empty, Input, Money, PageHeader, RVal, Segmented } from '../ui/kit';
import { Onboarding } from './Dashboard';

type Status = 'all' | 'closed' | 'open' | 'review' | 'issues';
type Sort = 'date' | 'net' | 'r';

export function Journal() {
  const { ds, openTrade, setEditor, deleteTrade, filters, toast } = useApp();
  const { query } = useRoute();
  const day = query.get('day') ?? '';
  const { filtered, ccy } = useAnalytics();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [sort, setSort] = useState<Sort>('date');
  const [limit, setLimit] = useState(50);
  const [toDelete, setToDelete] = useState<TradeMetrics | null>(null);
  const tz = ds.settings.timezone;
  const accName = useMemo(() => new Map(ds.accounts.map((a) => [a.id, a.name])), [ds.accounts]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let r = filtered.filter((m) => {
      if (day && (m.closeDateKey ?? m.openDateKey) !== day) return false;
      if (status === 'closed' && m.status !== 'closed') return false;
      if (status === 'open' && m.status !== 'open') return false;
      if (status === 'review' && !m.trade.needsReview) return false;
      if (status === 'issues' && !m.errors.length && m.trade.originalStop != null) return false;
      if (!needle) return true;
      const t = m.trade;
      return [t.symbol, t.setup, t.notes, t.entryReason, t.reflection, t.timeframe, t.externalId ?? '', t.emotion ?? '', m.session, accName.get(t.accountId) ?? ''].some((s) => s.toLowerCase().includes(needle));
    });
    const key = (m: TradeMetrics) => m.closedAt ?? m.openedAt ?? '';
    r = [...r].sort((a, b) => (sort === 'net' ? (b.netAcct ?? -Infinity) - (a.netAcct ?? -Infinity) : sort === 'r' ? (b.rMultiple ?? -Infinity) - (a.rMultiple ?? -Infinity) : key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
    return r;
  }, [filtered, q, status, sort, day, accName]);

  if (!ds.accounts.length) return <Onboarding />;

  const exportCsv = () => {
    const csv = tradesToCsv(rows, accName, tz);
    downloadText(`trade-iq-trades-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv').catch((e: Error) => toast(e.message, 'error'));
  };
  const reviewCount = filtered.filter((m) => m.trade.needsReview).length;

  return (
    <div>
      <PageHeader
        title="Trade Journal"
        subtitle={`${rows.length} of ${ds.trades.length} trades · one row per trading idea (partials grouped)`}
        actions={
          <>
            <Button icon="upload" onClick={() => navigate('import')}>Import</Button>
            <Button icon="download" onClick={exportCsv} disabled={!rows.length}>Export CSV</Button>
            <Button variant="primary" icon="plus" onClick={() => setEditor({ mode: 'new' })}>New trade</Button>
          </>
        }
      />
      <FilterBar />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Icon name="search" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol, setup, notes, ticket…" className="pl-8" aria-label="Search trades" />
        </div>
        <Segmented<Status>
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: 'All' },
            { value: 'closed', label: 'Closed' },
            { value: 'open', label: 'Open' },
            { value: 'review', label: `Needs review${reviewCount ? ` · ${reviewCount}` : ''}` },
            { value: 'issues', label: 'Issues' },
          ]}
        />
        <Segmented<Sort> value={sort} onChange={setSort} options={[{ value: 'date', label: 'Newest' }, { value: 'net', label: 'P&L' }, { value: 'r', label: 'R' }]} />
      </div>
      {day && (
        <div className="mb-3 flex items-center gap-2 text-xs text-muted">
          Showing trades closed on <span className="text-ink">{formatDateKey(day)}</span>
          <button className="text-accent hover:underline" onClick={() => navigate('journal')}>Show all days</button>
        </div>
      )}

      {!rows.length ? (
        <Empty
          icon="journal"
          title={ds.trades.length ? 'No trades match' : 'No trades yet'}
          action={!ds.trades.length && (
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon="plus" onClick={() => setEditor({ mode: 'new' })}>Log your first trade</Button>
              <Button icon="upload" onClick={() => navigate('import')}>Import MT5 history</Button>
            </div>
          )}
        >
          {ds.trades.length ? `Search or filters hide every trade${Object.values(filters).some(Boolean) ? ' — try clearing the filters above' : ''}.` : 'Use the + button to quick-add a trade in under 20 seconds, or import your MT5 history.'}
        </Empty>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-line bg-panel md:block">
            <table className="num w-full text-[13px] [&_td]:whitespace-nowrap">
              <thead className="border-b border-line text-[11px] uppercase tracking-wide text-dim">
                <tr>
                  <th className="px-3 py-2.5 text-left font-medium">Date ({tz.split('/').pop()})</th>
                  <th className="px-3 py-2.5 text-left font-medium">Instrument</th>
                  <th className="px-3 py-2.5 text-right font-medium">Size</th>
                  <th className="px-3 py-2.5 text-right font-medium">Entry → Exit</th>
                  <th className="px-3 py-2.5 text-right font-medium">Net P&L</th>
                  <th className="px-3 py-2.5 text-right font-medium">R</th>
                  <th className="px-3 py-2.5 text-left font-medium">Setup · session · emotion</th>
                  <th className="px-3 py-2.5 text-left font-medium">Flags</th>
                  <th className="w-24 px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((m) => (
                  <tr key={m.id} className="group cursor-pointer border-b border-line/70 last:border-0 hover:bg-hover/50" onClick={() => openTrade(m.id)}>
                    <td className="whitespace-nowrap px-3 py-2 text-muted">{formatDateTime(m.closedAt ?? m.openedAt, tz)}</td>
                    <td className="px-3 py-2">
                      <span className="font-medium text-ink">{m.symbol}</span>{' '}
                      <span className={cx('text-[11px] font-semibold', m.direction === 'long' ? 'text-pos-text' : 'text-neg-text')}>{m.direction === 'long' ? 'BUY' : 'SELL'}</span>
                      <div className="max-w-[160px] truncate text-[11px] text-dim">{accName.get(m.accountId)}</div>
                    </td>
                    <td className="px-3 py-2 text-right text-muted">{+m.exec.entryQty.toFixed(4)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-muted">
                      {formatPrice(m.exec.avgEntry)} → {m.exec.avgExit != null ? formatPrice(m.exec.avgExit) : '…'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {m.status === 'open' ? <Badge tone="accent">Open</Badge> : <Money value={m.netAcct} ccy={m.accountCurrency} />}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <RVal value={m.rMultiple} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="max-w-[170px] truncate text-muted">{m.trade.setup || <span className="text-dim">No setup</span>}</div>
                      <div className="text-[11px] text-dim">
                        {m.session} · {m.trade.emotion ? EMOTION_LABEL[m.trade.emotion] : 'no emotion'}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <Flags m={m} />
                    </td>
                    <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-0.5 opacity-60 group-hover:opacity-100">
                        <IconBtn icon="edit" label="Edit" onClick={() => setEditor({ mode: 'edit', trade: m.trade })} />
                        <IconBtn icon="copy" label="Duplicate" onClick={() => setEditor({ mode: 'duplicate', trade: m.trade })} />
                        <IconBtn icon="trash" label="Delete" onClick={() => setToDelete(m)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Mobile cards */}
          <div className="space-y-2 md:hidden">
            {rows.slice(0, limit).map((m) => (
              <button key={m.id} onClick={() => openTrade(m.id)} className="block w-full rounded-xl border border-line bg-panel p-3 text-left active:bg-hover">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{m.symbol}</span>
                    <span className={cx('text-[11px] font-semibold', m.direction === 'long' ? 'text-pos-text' : 'text-neg-text')}>{m.direction === 'long' ? 'BUY' : 'SELL'}</span>
                    <Flags m={m} />
                  </div>
                  {m.status === 'open' ? <Badge tone="accent">Open</Badge> : <Money value={m.netAcct} ccy={m.accountCurrency} className="font-semibold" />}
                </div>
                <div className="num mt-1 flex items-center justify-between text-xs text-dim">
                  <span>
                    {formatDateTime(m.closedAt ?? m.openedAt, tz)} · {m.trade.setup || 'No setup'}
                  </span>
                  <RVal value={m.rMultiple} />
                </div>
              </button>
            ))}
          </div>
          {rows.length > limit && (
            <div className="mt-3 text-center">
              <Button onClick={() => setLimit((l) => l + 100)}>Show more ({rows.length - limit} remaining)</Button>
            </div>
          )}
          <p className="mt-3 text-[11px] text-dim">Net P&L is shown in each trade's account currency. Totals on the dashboard use {ccy}.</p>
        </>
      )}
      <Confirm
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Delete this trade?"
        message={toDelete ? `${toDelete.symbol} ${toDelete.direction} (${formatMoney(toDelete.netAcct, toDelete.accountCurrency, { sign: true })}, ${formatR(toDelete.rMultiple)}) will be permanently deleted.` : ''}
        onConfirm={() => toDelete && deleteTrade(toDelete.id)}
      />
    </div>
  );
}

function Flags({ m }: { m: TradeMetrics }) {
  const t = m.trade;
  const exits = t.executions.filter((e) => e.side === 'exit').length;
  const entries = t.executions.filter((e) => e.side === 'entry').length;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {t.needsReview && <Badge tone="warn" title="Quick-added or imported — complete the details">Review</Badge>}
      {exits > 1 && <Badge tone="dim" title="Partial closes">{exits} exits</Badge>}
      {entries > 1 && <Badge tone="dim" title="Scale-in">{entries} entries</Badge>}
      {m.riskIncreased && <Badge tone="neg" title="Stop moved further away after entry">SL moved</Badge>}
      {t.originalStop == null && <Badge tone="dim" title="No stop loss recorded — R unavailable">No SL</Badge>}
      {(t.screenshotBefore || t.screenshotAfter) && (
        <span className="text-dim" title="Has screenshots">
          <Icon name="image" size={13} />
        </span>
      )}
      {m.errors.length > 0 && <Badge tone="neg" title={m.errors.join(' ')}>!</Badge>}
    </span>
  );
}

function IconBtn({ icon, label, onClick }: { icon: 'edit' | 'copy' | 'trash'; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className={cx('grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink', icon === 'trash' && 'hover:text-neg-text')}>
      <Icon name={icon} size={14} />
    </button>
  );
}
