import type { EdgeGroup } from '../engine/edge';
import { VERDICT_TEXT } from '../engine/edge';
import type { GroupStats } from '../engine/groups';
import { formatMoney, formatNum, formatPct, formatR } from '../engine/money';
import { Badge, cx, Money, RVal, SampleBadge } from './kit';

export function BreakdownTable({ groups, ccy, label, showVerdict = false, showDD = false, highlight }: { groups: (GroupStats | EdgeGroup)[]; ccy: string; label: string; showVerdict?: boolean; showDD?: boolean; highlight?: string | null }) {
  if (!groups.length) return <p className="py-4 text-center text-xs text-dim">No closed trades.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="num w-full min-w-[640px] text-xs">
        <thead className="text-[10px] uppercase tracking-wide text-dim">
          <tr className="border-b border-line">
            <th className="py-2 pr-2 text-left font-medium">{label}</th>
            <th className="px-2 py-2 text-right font-medium">Trades</th>
            <th className="px-2 py-2 text-right font-medium">Win rate</th>
            <th className="px-2 py-2 text-right font-medium">Net P&L</th>
            <th className="px-2 py-2 text-right font-medium">PF</th>
            <th className="px-2 py-2 text-right font-medium">Avg R</th>
            <th className="px-2 py-2 text-right font-medium">Expectancy</th>
            {showDD && <th className="px-2 py-2 text-right font-medium">Max DD</th>}
            <th className="px-2 py-2 text-right font-medium" title="95% range of the true average R, given this sample">Avg R 95% range</th>
            <th className="py-2 pl-2 text-left font-medium">{showVerdict ? 'Verdict' : 'Sample'}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key} className={cx('border-b border-line/60 last:border-0', highlight === g.key && 'bg-accent/8')}>
              <td className="py-1.5 pr-2 font-medium text-ink">{g.key}</td>
              <td className="px-2 py-1.5 text-right text-muted">{g.n}</td>
              <td className="px-2 py-1.5 text-right">{formatPct(g.winRate)}</td>
              <td className="px-2 py-1.5 text-right"><Money value={g.net} ccy={ccy} /></td>
              <td className="px-2 py-1.5 text-right">{formatNum(g.profitFactor)}</td>
              <td className="px-2 py-1.5 text-right"><RVal value={g.avgR} /></td>
              <td className="px-2 py-1.5 text-right text-muted">{formatMoney(g.expectancy, ccy, { sign: true })}</td>
              {showDD && <td className="px-2 py-1.5 text-right text-muted" title={formatMoney(-g.maxDrawdown, ccy)}>{g.maxDrawdownR ? formatR(-g.maxDrawdownR, 1) : '—'}</td>}
              <td className="whitespace-nowrap px-2 py-1.5 text-right text-dim">{g.ci ? `${formatR(g.ci.low, 1)} … ${formatR(g.ci.high, 1)}` : '—'}</td>
              <td className="py-1.5 pl-2">
                {showVerdict && 'verdict' in g ? (
                  <Badge tone={g.verdict === 'edge' ? 'pos' : g.verdict === 'leak' ? 'neg' : g.verdict === 'low' ? 'warn' : 'dim'} title={VERDICT_TEXT[g.verdict].detail}>
                    {VERDICT_TEXT[g.verdict].label}
                  </Badge>
                ) : (
                  <SampleBadge n={g.n} level={g.confidence} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
