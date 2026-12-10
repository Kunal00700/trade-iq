import { useMemo, useState } from 'react';
import { activeFilterCount, EMPTY_FILTERS, type Filters } from '../engine/filters';
import { addDaysKey, zonedParts } from '../engine/time';
import { OFF_HOURS } from '../engine/types';
import { useApp } from '../state/AppContext';
import { Icon } from './icons';
import { Button, cx, inputCls, Select } from './kit';

export function useFilterOptions() {
  const { ds } = useApp();
  return useMemo(() => {
    const symbols = [...new Set([...ds.instruments.map((i) => i.symbol), ...ds.trades.map((t) => t.symbol)])].sort();
    const setups = [...new Set([...ds.settings.setups, ...ds.trades.map((t) => t.setup).filter(Boolean)])];
    const tfs = [...new Set([...ds.settings.timeframes.filter((tf) => ds.trades.some((t) => t.timeframe === tf)), ...ds.trades.map((t) => t.timeframe).filter(Boolean)])];
    const sessions = [...ds.settings.sessions.map((s) => s.name), OFF_HOURS];
    return { symbols, setups, tfs, sessions, accounts: ds.accounts };
  }, [ds]);
}

const PRESETS = [
  { id: 'all', label: 'All time' },
  { id: '7', label: '7D' },
  { id: '30', label: '30D' },
  { id: '90', label: '90D' },
  { id: 'ytd', label: 'YTD' },
] as const;

export function FilterBar({ showAccount = true }: { showAccount?: boolean }) {
  const { filters, setFilters, ds } = useApp();
  const o = useFilterOptions();
  const [more, setMore] = useState(false);
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  const today = zonedParts(new Date(), ds.settings.timezone).dateKey;
  const preset = !filters.from && !filters.to ? 'all' : filters.to === '' && filters.from === `${today.slice(0, 4)}-01-01` ? 'ytd' : PRESETS.find((p) => /^\d+$/.test(p.id) && filters.from === addDaysKey(today, -(+p.id - 1)) && !filters.to)?.id ?? 'custom';
  const applyPreset = (id: string) => {
    if (id === 'all') set({ from: '', to: '' });
    else if (id === 'ytd') set({ from: `${today.slice(0, 4)}-01-01`, to: '' });
    else set({ from: addDaysKey(today, -(+id - 1)), to: '' });
  };
  const count = activeFilterCount(filters);
  const selects = (
    <>
      {showAccount && (
        <Select ariaLabel="Account" className="w-auto min-w-[140px]" value={filters.accountId} onChange={(v) => set({ accountId: v })} placeholder="All accounts" options={o.accounts.map((a) => ({ value: a.id, label: `${a.name}${a.archived ? ' (archived)' : ''}` }))} />
      )}
      <Select ariaLabel="Instrument" className="w-auto min-w-[120px]" value={filters.symbol} onChange={(v) => set({ symbol: v })} placeholder="All instruments" options={o.symbols} />
      <Select ariaLabel="Setup" className="w-auto min-w-[120px]" value={filters.setup} onChange={(v) => set({ setup: v })} placeholder="All setups" options={[...o.setups, 'No setup']} />
      <Select ariaLabel="Session" className="w-auto min-w-[120px]" value={filters.session} onChange={(v) => set({ session: v })} placeholder="All sessions" options={o.sessions} />
      <Select ariaLabel="Direction" className="w-auto min-w-[110px]" value={filters.direction} onChange={(v) => set({ direction: v as Filters['direction'] })} placeholder="Long & short" options={[{ value: 'long', label: 'Long only' }, { value: 'short', label: 'Short only' }]} />
      <Select ariaLabel="Timeframe" className="w-auto min-w-[110px]" value={filters.timeframe} onChange={(v) => set({ timeframe: v })} placeholder="All timeframes" options={[...o.tfs, 'Not recorded']} />
    </>
  );
  return (
    <div className="mb-4 rounded-xl border border-line bg-panel p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-line bg-bg p-0.5">
          {PRESETS.map((p) => (
            <button key={p.id} onClick={() => applyPreset(p.id)} className={cx('h-8 rounded-md px-2.5 text-xs font-medium', preset === p.id ? 'bg-hover text-ink' : 'text-muted hover:text-ink')}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <input type="date" aria-label="From date" className={cx(inputCls, 'w-[140px]')} value={filters.from} onChange={(e) => set({ from: e.target.value })} />
          <span className="text-dim">–</span>
          <input type="date" aria-label="To date" className={cx(inputCls, 'w-[140px]')} value={filters.to} onChange={(e) => set({ to: e.target.value })} />
        </div>
        <div className="hidden flex-wrap items-center gap-2 xl:flex">{selects}</div>
        <Button size="sm" variant="ghost" icon="filter" className="xl:hidden" onClick={() => setMore((m) => !m)}>
          Filters{count ? ` (${count})` : ''}
        </Button>
        {count > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setFilters(EMPTY_FILTERS)}>
            <Icon name="x" size={13} /> Clear
          </Button>
        )}
      </div>
      {more && <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:hidden">{selects}</div>}
    </div>
  );
}
