import { useMemo, useState } from 'react';
import { findEdges, overallEdge, VERDICT_TEXT, type EdgeCategory } from '../engine/edge';
import { formatMoney, formatNum, formatPct, formatR } from '../engine/money';
import { useApp } from '../state/AppContext';
import { useAnalytics } from '../state/useAnalytics';
import { BreakdownTable } from '../ui/BreakdownTable';
import { FilterBar } from '../ui/FilterBar';
import { Icon } from '../ui/icons';
import { Badge, Card, Empty, Notice, PageHeader, RVal, SampleBadge } from '../ui/kit';
import { Onboarding } from './Dashboard';

export function EdgeFinder() {
  const { ds } = useApp();
  const { filtered, closed, ccy } = useAnalytics();
  const cats = useMemo(() => findEdges(filtered, ds.settings, ds.accounts), [filtered, ds.settings, ds.accounts]);
  const all = useMemo(() => overallEdge(filtered), [filtered]);
  if (!ds.accounts.length) return <Onboarding />;

  const supported = cats.flatMap((c) => c.groups.filter((g) => g.verdict === 'edge').map((g) => ({ cat: c.key, g })));
  const leaks = cats.flatMap((c) => c.groups.filter((g) => g.verdict === 'leak').map((g) => ({ cat: c.key, g })));

  return (
    <div>
      <PageHeader title="Trading Edge Finder" subtitle="Where your results are repeatable — and where they are probably just noise" />
      <FilterBar />
      {!closed.length ? (
        <Empty icon="target" title="No closed trades match these filters" />
      ) : (
        <>
          <div className="mb-3 grid gap-3 lg:grid-cols-[1.2fr_1fr]">
            <Card title="Overall" actions={<SampleBadge n={all.n} level={all.confidence} />}>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={all.verdict === 'edge' ? 'pos' : all.verdict === 'leak' ? 'neg' : all.verdict === 'low' ? 'warn' : 'dim'}>{VERDICT_TEXT[all.verdict].label}</Badge>
                <span className="text-xs text-muted">{VERDICT_TEXT[all.verdict].detail}</span>
              </div>
              <div className="num mt-3 grid grid-cols-3 gap-2 text-xs">
                <Mini k="Win rate" v={formatPct(all.winRate)} />
                <Mini k="Net" v={formatMoney(all.net, ccy, { compact: true, sign: true })} />
                <Mini k="PF" v={formatNum(all.profitFactor)} />
                <Mini k="Avg R" v={formatR(all.avgR)} />
                <Mini k="Max DD" v={formatR(-all.maxDrawdownR, 1)} />
                <Mini k="95% range" v={all.ci ? `${formatR(all.ci.low, 2)} … ${formatR(all.ci.high, 2)}` : '—'} />
              </div>
            </Card>
            <Card title="How to read this">
              <ul className="space-y-1.5 text-xs leading-relaxed text-muted">
                <li><b className="text-ink">Supported edge</b> needs 30+ trades and a 95% range of average R that stays above 0R. Anything else may be luck.</li>
                <li><b className="text-warn">LOW CONFIDENCE</b> = under 30 trades. Under 10 = no conclusion at all.</li>
                <li>A “best” group is named only with {ds.settings.edgeMinSample}+ trades (change in Settings). Max DD is the largest fall of that group's cumulative R.</li>
                <li>“Consistent” means both halves of the group's history (older vs newer) point the same way.</li>
              </ul>
            </Card>
          </div>
          {(supported.length > 0 || leaks.length > 0) && (
            <div className="mb-3 grid gap-3 md:grid-cols-2">
              <Card title="Statistically supported strengths">
                {supported.length ? supported.map(({ cat, g }) => <Pill key={cat + g.key} label={g.key} n={g.n} r={g.avgR} consistent={g.consistent} />) : <p className="text-xs text-dim">None yet.</p>}
              </Card>
              <Card title="Statistically supported leaks">
                {leaks.length ? leaks.map(({ cat, g }) => <Pill key={cat + g.key} label={g.key} n={g.n} r={g.avgR} consistent={g.consistent} />) : <p className="text-xs text-dim">None yet.</p>}
              </Card>
            </div>
          )}
          <div className="grid gap-3 xl:grid-cols-2">
            {cats.map((c) => (
              <Category key={c.key} c={c} ccy={ccy} />
            ))}
          </div>
          <Notice className="mt-3">Edge Finder describes your past results. It is not a prediction or a trading signal. Patterns can stop working as markets and your behaviour change.</Notice>
        </>
      )}
    </div>
  );
}

function Mini({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel2 px-2 py-1.5">
      <div className="text-[10px] text-dim">{k}</div>
      <div className="truncate text-ink">{v}</div>
    </div>
  );
}

function Pill({ label, n, r, consistent }: { label: string; n: number; r: number | null; consistent: boolean | null }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line/60 py-1.5 text-xs last:border-0">
      <span className="text-ink">{label}</span>
      <span className="num flex items-center gap-2 text-dim">
        n={n} <RVal value={r} />
        {consistent != null && <Badge tone={consistent ? 'pos' : 'warn'}>{consistent ? 'Consistent' : 'Unstable'}</Badge>}
      </span>
    </div>
  );
}

function Category({ c, ccy }: { c: EdgeCategory; ccy: string }) {
  const [open, setOpen] = useState(false);
  const b = c.best;
  return (
    <Card title={c.title} subtitle={c.note}>
      {b ? (
        <div className="mb-2 rounded-lg border border-line bg-panel2 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink">{b.key}</span>
            <Badge tone={b.verdict === 'edge' ? 'pos' : b.verdict === 'leak' ? 'neg' : b.verdict === 'low' ? 'warn' : 'dim'} title={VERDICT_TEXT[b.verdict].detail}>
              {VERDICT_TEXT[b.verdict].label}
            </Badge>
          </div>
          <div className="num grid grid-cols-4 gap-2 text-xs">
            <Mini k="Trades" v={String(b.n)} />
            <Mini k="Win rate" v={formatPct(b.winRate)} />
            <Mini k="Net" v={formatMoney(b.net, ccy, { compact: true, sign: true })} />
            <Mini k="PF" v={formatNum(b.profitFactor)} />
            <Mini k="Avg R" v={formatR(b.avgR)} />
            <Mini k="Expectancy" v={formatMoney(b.expectancy, ccy, { compact: true, sign: true })} />
            <Mini k="Max DD" v={formatR(-b.maxDrawdownR, 1)} />
            <Mini k="Consistency" v={b.consistent == null ? 'n<20' : b.consistent ? 'Both halves' : 'Mixed'} />
          </div>
          {c.worst && c.worst.key !== b.key && (
            <p className="mt-2 text-[11px] text-dim">
              Weakest group with enough trades: <span className="text-muted">{c.worst.key}</span> at {formatR(c.worst.avgR)} (n={c.worst.n}, {VERDICT_TEXT[c.worst.verdict].label.toLowerCase()}).
            </p>
          )}
        </div>
      ) : (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-3 text-xs text-dim">
          <Icon name="info" size={14} /> Not enough trades in any single group yet.
        </div>
      )}
      <button className="text-xs text-accent hover:underline" onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide' : 'Show'} all {c.groups.length} groups
      </button>
      {open && (
        <div className="mt-2">
          <BreakdownTable groups={c.groups} ccy={ccy} label={c.title.replace('Best ', '')} showVerdict showDD highlight={b?.key} />
        </div>
      )}
    </Card>
  );
}
