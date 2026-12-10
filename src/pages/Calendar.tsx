import { useMemo, useState } from 'react';
import { formatMoney } from '../engine/money';
import { dailyPnl } from '../engine/stats';
import { formatDateKey, formatDateTime, WEEKDAYS, zonedParts } from '../engine/time';
import { useApp } from '../state/AppContext';
import { useAnalytics } from '../state/useAnalytics';
import { FilterBar } from '../ui/FilterBar';
import { cellColor } from '../ui/Heatmap';
import { Icon } from '../ui/icons';
import { Button, Card, cx, Money, PageHeader, RVal, Stat } from '../ui/kit';
import { Onboarding } from './Dashboard';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function CalendarPage() {
  const { ds, openTrade } = useApp();
  const { closed, ccy } = useAnalytics();
  const tz = ds.settings.timezone;
  const today = zonedParts(new Date(), tz);
  const [ym, setYm] = useState({ y: today.year, m: today.month });
  const [selected, setSelected] = useState<string | null>(null);
  const days = useMemo(() => dailyPnl(closed), [closed]);

  const grid = useMemo(() => {
    const first = new Date(Date.UTC(ym.y, ym.m - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(ym.y, ym.m, 0)).getUTCDate();
    const cells: (string | null)[] = Array(lead).fill(null);
    for (let d = 1; d <= count; d++) cells.push(`${ym.y}-${String(ym.m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    while (cells.length % 7) cells.push(null);
    const weeks: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }, [ym]);

  const monthKey = `${ym.y}-${String(ym.m).padStart(2, '0')}`;
  const monthDays = [...days.values()].filter((d) => d.dateKey.startsWith(monthKey));
  const maxAbs = Math.max(0, ...monthDays.map((d) => Math.abs(d.net)));
  const net = monthDays.reduce((a, d) => a + d.net, 0);
  const green = monthDays.filter((d) => d.net > 0).length;
  const red = monthDays.filter((d) => d.net < 0).length;
  const best = monthDays.reduce<typeof monthDays[number] | null>((b, d) => (!b || d.net > b.net ? d : b), null);
  const worst = monthDays.reduce<typeof monthDays[number] | null>((b, d) => (!b || d.net < b.net ? d : b), null);
  const shift = (k: number) => {
    const m0 = ym.m - 1 + k;
    setYm({ y: ym.y + Math.floor(m0 / 12), m: (((m0 % 12) + 12) % 12) + 1 });
    setSelected(null);
  };
  const dayTrades = selected ? closed.filter((m) => m.closeDateKey === selected) : [];

  if (!ds.accounts.length) return <Onboarding />;

  return (
    <div>
      <PageHeader title="Trading Calendar" subtitle={`Realized P&L by the day trades closed (${tz})`} />
      <FilterBar />
      <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Stat label={`${MONTHS[ym.m - 1]} net`} value={<Money value={net} ccy={ccy} />} sub={`${monthDays.reduce((a, d) => a + d.trades, 0)} trades`} />
        <Stat label="Green / red days" value={`${green} / ${red}`} sub={green + red ? `${Math.round((green / (green + red)) * 100)}% green days` : undefined} />
        <Stat label="Best day" value={<Money value={best?.net} ccy={ccy} />} sub={best ? formatDateKey(best.dateKey) : undefined} />
        <Stat label="Worst day" value={<Money value={worst?.net} ccy={ccy} />} sub={worst ? formatDateKey(worst.dateKey) : undefined} />
      </div>
      <Card
        title={`${MONTHS[ym.m - 1]} ${ym.y}`}
        actions={
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => shift(-1)} title="Previous month"><Icon name="chevronLeft" /></Button>
            <Button size="sm" variant="ghost" onClick={() => { setYm({ y: today.year, m: today.month }); setSelected(null); }}>Today</Button>
            <Button size="sm" variant="ghost" onClick={() => shift(1)} title="Next month"><Icon name="chevronRight" /></Button>
          </div>
        }
      >
        <div className="grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,0.9fr)] gap-1 text-[10px] uppercase tracking-wide text-dim sm:gap-1.5">
          {WEEKDAYS.map((d) => <div key={d} className="px-1 pb-1">{d}</div>)}
          <div className="px-1 pb-1 text-right">Week</div>
          {grid.map((week, wi) => {
            const wk = week.filter(Boolean).map((k) => days.get(k as string)).filter(Boolean);
            const wnet = wk.reduce((a, d) => a + d!.net, 0);
            return [
              ...week.map((k, di) => {
                if (!k) return <div key={`${wi}-${di}`} />;
                const d = days.get(k);
                const isToday = k === today.dateKey;
                return (
                  <button
                    key={k}
                    onClick={() => setSelected(d ? k : null)}
                    className={cx('num flex min-h-[54px] flex-col justify-between rounded-lg border p-1.5 text-left normal-case tracking-normal sm:min-h-[72px]', selected === k ? 'border-accent' : 'border-line', isToday && 'ring-1 ring-accent/50', !d && 'cursor-default')}
                    style={{ background: d ? cellColor(d.net, maxAbs) : '#12161b' }}
                    aria-label={`${formatDateKey(k)}: ${d ? formatMoney(d.net, ccy, { sign: true }) : 'no trades'}`}
                  >
                    <span className="text-[10px] text-ink/70">{Number(k.slice(8))}</span>
                    {d && (
                      <span>
                        <span className="block truncate text-[11px] font-semibold text-white">{formatMoney(d.net, ccy, { compact: true, sign: true })}</span>
                        <span className="hidden text-[10px] text-white/75 sm:block">{d.trades} trade{d.trades > 1 ? 's' : ''}</span>
                      </span>
                    )}
                  </button>
                );
              }),
              <div key={`w${wi}`} className="num flex flex-col items-end justify-center rounded-lg border border-line/50 px-1.5 text-right normal-case tracking-normal">
                {wk.length ? <Money value={wnet} ccy={ccy} compact className="text-[11px] font-medium" /> : <span className="text-dim">—</span>}
              </div>,
            ];
          })}
        </div>
      </Card>
      {selected && (
        <Card className="mt-3" title={`Trades closed on ${formatDateKey(selected)}`}>
          <div className="divide-y divide-line">
            {dayTrades.map((m) => (
              <button key={m.id} onClick={() => openTrade(m.id)} className="flex w-full items-center justify-between gap-3 py-2 text-left text-xs hover:bg-hover/40">
                <span>
                  <span className="font-medium text-ink">{m.symbol}</span> <span className="text-dim">{m.direction === 'long' ? 'Buy' : 'Sell'} · {m.trade.setup || 'No setup'} · {formatDateTime(m.closedAt, tz)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <RVal value={m.rMultiple} />
                  <Money value={m.net} ccy={ccy} />
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
