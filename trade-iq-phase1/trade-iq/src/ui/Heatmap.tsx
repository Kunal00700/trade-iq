// Daily P&L calendar heatmap. Diverging green/red intensity by |net|, value always in the tooltip with a sign.
import { useMemo, useState } from 'react';
import { formatMoney } from '../engine/money';
import type { DayStat } from '../engine/stats';
import { addDaysKey, formatDateKey, WEEKDAYS } from '../engine/time';
import { cx } from './kit';

export function cellColor(net: number | undefined, maxAbs: number): string {
  if (net == null) return 'transparent';
  if (Math.abs(net) < 1e-9) return '#2a3039';
  const t = Math.min(1, Math.abs(net) / (maxAbs || 1));
  const a = 0.25 + 0.75 * Math.sqrt(t);
  return net > 0 ? `rgba(43,184,91,${a})` : `rgba(204,50,55,${a})`;
}

function weekdayIndex(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
}

/** Compact GitHub-style grid of the last `weeks` weeks ending at `todayKey`. */
export function DayHeatmap({ days, todayKey, ccy, weeks = 18, onSelect }: { days: Map<string, DayStat>; todayKey: string; ccy: string; weeks?: number; onSelect?: (key: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const { cols, maxAbs } = useMemo(() => {
    const end = addDaysKey(todayKey, 6 - weekdayIndex(todayKey));
    const start = addDaysKey(end, -(weeks * 7 - 1));
    const cols: string[][] = [];
    for (let w = 0; w < weeks; w++) cols.push(Array.from({ length: 7 }, (_, d) => addDaysKey(start, w * 7 + d)));
    let maxAbs = 0;
    for (const c of cols) for (const k of c) maxAbs = Math.max(maxAbs, Math.abs(days.get(k)?.net ?? 0));
    return { cols, maxAbs };
  }, [days, todayKey, weeks]);
  const h = hover ? days.get(hover) : undefined;
  return (
    <div>
      <div className="flex gap-[3px] overflow-x-auto pb-1">
        <div className="mr-1 flex flex-col gap-[3px] pt-0">
          {WEEKDAYS.map((d, i) => (
            <div key={d} className="flex h-[14px] items-center text-[9px] text-dim">
              {i % 2 === 0 ? d : ''}
            </div>
          ))}
        </div>
        {cols.map((c, i) => (
          <div key={i} className="flex flex-col gap-[3px]">
            {c.map((k) => {
              const d = days.get(k);
              const future = k > todayKey;
              return (
                <button
                  key={k}
                  type="button"
                  onMouseEnter={() => setHover(k)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(k)}
                  onClick={() => d && onSelect?.(k)}
                  aria-label={`${formatDateKey(k)}: ${d ? formatMoney(d.net, ccy, { sign: true }) : 'no trades'}`}
                  className={cx('h-[14px] w-[14px] rounded-[3px] border', future ? 'border-transparent' : 'border-[#1f252d]', d && onSelect && 'cursor-pointer')}
                  style={{ background: future ? 'transparent' : d ? cellColor(d.net, maxAbs) : '#151a20' }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 h-4 text-[11px] text-dim">
        {hover ? (
          <>
            <span className="text-muted">{formatDateKey(hover)}</span>
            {h ? (
              <>
                {' · '}
                <span className={h.net >= 0 ? 'text-pos-text' : 'text-neg-text'}>{formatMoney(h.net, ccy, { sign: true })}</span> · {h.trades} trade{h.trades === 1 ? '' : 's'} ({h.wins}W / {h.losses}L)
              </>
            ) : (
              ' · no closed trades'
            )}
          </>
        ) : (
          'Hover a day for details. Darker = larger result; green = net profit, red = net loss.'
        )}
      </div>
    </div>
  );
}
