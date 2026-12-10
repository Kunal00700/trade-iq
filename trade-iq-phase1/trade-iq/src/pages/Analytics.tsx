import { useMemo, useState } from 'react';
import { breakdown, getDimension, type DimensionKey } from '../engine/groups';
import { formatDuration, formatNum, formatPct, formatR, mean } from '../engine/money';
import type { TradeMetrics } from '../engine/trade';
import { useApp } from '../state/AppContext';
import { useAnalytics } from '../state/useAnalytics';
import { BreakdownTable } from '../ui/BreakdownTable';
import { GroupBars, type BarMetric } from '../ui/charts';
import { FilterBar } from '../ui/FilterBar';
import { Card, Empty, PageHeader, RVal, SampleBadge, Segmented, Select } from '../ui/kit';
import { confidenceLevel } from '../engine/groups';
import { Onboarding } from './Dashboard';

const DIMS: { key: DimensionKey; label: string }[] = [
  { key: 'symbol', label: 'Instrument' },
  { key: 'session', label: 'Session' },
  { key: 'timeframe', label: 'Timeframe' },
  { key: 'setup', label: 'Setup' },
  { key: 'weekday', label: 'Weekday' },
  { key: 'hour', label: 'Hour' },
  { key: 'direction', label: 'Long vs short' },
  { key: 'bias', label: 'Bias alignment' },
  { key: 'holding', label: 'Holding time' },
  { key: 'emotion', label: 'Emotion' },
  { key: 'confidence', label: 'Confidence' },
  { key: 'plan', label: 'Plan adherence' },
  { key: 'account', label: 'Account' },
];

export function Analytics() {
  const { ds } = useApp();
  const { filtered, closed, ccy } = useAnalytics();
  const [dim, setDim] = useState<DimensionKey>('symbol');
  const [metric, setMetric] = useState<BarMetric>('net');
  const groups = useMemo(() => breakdown(filtered, getDimension(dim, ds.settings, ds.accounts)), [filtered, dim, ds.settings, ds.accounts]);
  if (!ds.accounts.length) return <Onboarding />;
  const label = DIMS.find((d) => d.key === dim)!.label;

  return (
    <div>
      <PageHeader title="Analytics" subtitle={`${closed.length} closed trades · every breakdown shows its sample size`} />
      <FilterBar />
      {!closed.length ? (
        <Empty icon="analytics" title="No closed trades match these filters" />
      ) : (
        <div className="space-y-3">
          <Card
            title={`Performance by ${label.toLowerCase()}`}
            actions={<Segmented value={metric} onChange={setMetric} options={[{ value: 'net', label: 'Net P&L' }, { value: 'avgR', label: 'Avg R' }, { value: 'winRate', label: 'Win %' }]} />}
          >
            <div className="mb-3 hidden flex-wrap gap-1 md:flex">
              {DIMS.map((d) => (
                <button key={d.key} onClick={() => setDim(d.key)} className={`h-7 rounded-md border px-2.5 text-xs ${dim === d.key ? 'border-accent bg-accent/10 text-ink' : 'border-line text-muted hover:text-ink'}`}>
                  {d.label}
                </button>
              ))}
            </div>
            <div className="mb-3 md:hidden">
              <Select value={dim} onChange={(v) => setDim(v as DimensionKey)} options={DIMS.map((d) => ({ value: d.key, label: d.label }))} />
            </div>
            <GroupBars groups={groups} ccy={ccy} metric={metric} horizontal={groups.length > 8 && dim !== 'hour'} height={240} />
            <div className="mt-3">
              <BreakdownTable groups={groups} ccy={ccy} label={label} />
            </div>
          </Card>
          <div className="grid gap-3 lg:grid-cols-3">
            <HoldingCard closed={closed} />
            <RiskRewardCard closed={closed} />
            <ExcursionCard closed={closed} />
          </div>
        </div>
      )}
    </div>
  );
}

function Line({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2 py-1 text-xs">
      <span className="text-dim">{k}</span>
      <span className="num text-ink">{v}</span>
    </div>
  );
}

const hold = (rows: TradeMetrics[]) => mean(rows.filter((m) => m.holdingMinutes != null).map((m) => m.holdingMinutes as number));

function HoldingCard({ closed }: { closed: TradeMetrics[] }) {
  const w = closed.filter((m) => m.outcome === 'win');
  const l = closed.filter((m) => m.outcome === 'loss');
  return (
    <Card title="Average holding time" actions={<SampleBadge n={closed.length} level={confidenceLevel(closed.length)} />}>
      <Line k="All trades" v={formatDuration(hold(closed))} />
      <Line k={`Winners (${w.length})`} v={formatDuration(hold(w))} />
      <Line k={`Losers (${l.length})`} v={formatDuration(hold(l))} />
      <p className="mt-2 text-[11px] text-dim">If losers are held much longer than winners, losses may be running. See the Holding time breakdown above for results by duration.</p>
    </Card>
  );
}

function RiskRewardCard({ closed }: { closed: TradeMetrics[] }) {
  const withRR = closed.filter((m) => m.plannedRR != null);
  const plannedRR = mean(withRR.map((m) => m.plannedRR as number));
  const winners = withRR.filter((m) => m.outcome === 'win');
  const achievedW = mean(winners.filter((m) => m.achievedRR != null).map((m) => m.achievedRR as number));
  const reachedTarget = winners.filter((m) => (m.achievedRR ?? 0) >= (m.plannedRR as number) * 0.95).length;
  const losers = closed.filter((m) => m.outcome === 'loss' && m.rMultiple != null);
  const bigLoss = losers.filter((m) => (m.rMultiple as number) < -1.1).length;
  return (
    <Card title="Risk / reward" actions={<SampleBadge n={withRR.length} level={confidenceLevel(withRR.length)} />}>
      <Line k="Avg planned RR" v={plannedRR != null ? `1 : ${formatNum(plannedRR)}` : '—'} />
      <Line k="Avg achieved RR on winners" v={formatNum(achievedW)} />
      <Line k="Winners that reached target" v={winners.length ? `${reachedTarget} / ${winners.length} (${formatPct(reachedTarget / winners.length, 0)})` : '—'} />
      <Line k="Avg R on losers" v={<RVal value={mean(losers.map((m) => m.rMultiple as number))} />} />
      <Line k="Losses worse than −1.1R" v={losers.length ? `${bigLoss} / ${losers.length}` : '—'} />
    </Card>
  );
}

function ExcursionCard({ closed }: { closed: TradeMetrics[] }) {
  const rows = closed.filter((m) => m.maeR != null && m.mfeR != null);
  const w = rows.filter((m) => m.outcome === 'win');
  const l = rows.filter((m) => m.outcome === 'loss');
  const leftOnTable = w.filter((m) => m.plannedRR != null && (m.mfeR as number) >= (m.plannedRR as number) && (m.achievedRR ?? 0) < (m.plannedRR as number) * 0.95).length;
  const nearStopWinners = w.filter((m) => (m.maeR as number) >= 0.8).length;
  return (
    <Card title="MAE / MFE" subtitle="In R, from recorded worst/best prices" actions={<SampleBadge n={rows.length} level={confidenceLevel(rows.length)} />}>
      {!rows.length ? (
        <p className="text-xs text-dim">Record the worst and best price reached on your trades to see excursion analysis.</p>
      ) : (
        <>
          <Line k="Avg MAE — winners / losers" v={`${formatR(-(mean(w.map((m) => m.maeR as number)) ?? 0))} / ${formatR(-(mean(l.map((m) => m.maeR as number)) ?? 0))}`} />
          <Line k="Avg MFE — winners / losers" v={`${formatR(mean(w.map((m) => m.mfeR as number)))} / ${formatR(mean(l.map((m) => m.mfeR as number)))}`} />
          <Line k="Winners that hit target price but exited early" v={`${leftOnTable} / ${w.length}`} />
          <Line k="Winners that came within 0.2R of the stop" v={`${nearStopWinners} / ${w.length}`} />
        </>
      )}
    </Card>
  );
}
