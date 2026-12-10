// Chart components (Recharts). Thin marks, rounded data-ends anchored to the zero baseline,
// recessive grid, hover tooltips on every mark. Positive/negative always carries a +/− sign too.
import type { ReactNode } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { GroupStats } from '../engine/groups';
import { formatMoney, formatNum, formatPct, formatR } from '../engine/money';
import type { EquityPoint, HistogramBin, RollingPoint } from '../engine/stats';
import { formatDateTime } from '../engine/time';

export const C = { pos: '#2bb85b', neg: '#cc3237', blue: '#338ced', orange: '#e76624', aqua: '#00a888', grid: '#1f252d', axis: '#7d8693', dd: '#cc3237' };

const axisProps = { stroke: C.grid, tickLine: false, axisLine: false, tick: { fill: C.axis, fontSize: 11 } } as const;

function TipBox({ title, rows }: { title?: ReactNode; rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="min-w-[150px] rounded-lg border border-line2 bg-[#0f1216]/95 px-3 py-2 text-xs shadow-xl">
      {title && <div className="mb-1 font-medium text-ink">{title}</div>}
      {rows.map(([k, v], i) => (
        <div key={i} className="flex justify-between gap-4 py-0.5">
          <span className="text-dim">{k}</span>
          <span className="num text-ink">{v}</span>
        </div>
      ))}
    </div>
  );
}

/** Bar shape with a 4px rounded data end; the end touching the zero baseline stays square. */
function RoundedBar(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; value?: number | number[]; payload?: { value?: number } }) {
  const { x = 0, y = 0, width = 0, fill } = props;
  let { height = 0 } = props;
  if (!width || !height) return null;
  const raw = Array.isArray(props.value) ? props.value[1] - props.value[0] : props.value ?? 0;
  const neg = raw < 0;
  let top = y;
  if (height < 0) {
    top = y + height;
    height = -height;
  }
  const r = Math.min(4, width / 2, height);
  const path = neg
    ? `M${x},${top} h${width} v${height - r} a${r},${r} 0 0 1 -${r},${r} h-${width - 2 * r} a${r},${r} 0 0 1 -${r},-${r} z`
    : `M${x},${top + height} v-${height - r} a${r},${r} 0 0 1 ${r},-${r} h${width - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${height - r} z`;
  return <path d={path} fill={fill} />;
}

function HRoundedBar(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; value?: number | number[] }) {
  const { y = 0, height = 0, fill } = props;
  let { x = 0, width = 0 } = props;
  if (!width || !height) return null;
  const raw = Array.isArray(props.value) ? props.value[1] - props.value[0] : props.value ?? 0;
  if (width < 0) {
    x = x + width;
    width = -width;
  }
  const r = Math.min(4, height / 2, width);
  const path =
    raw < 0
      ? `M${x + width},${y} h-${width - r} a${r},${r} 0 0 0 -${r},${r} v${height - 2 * r} a${r},${r} 0 0 0 ${r},${r} h${width - r} z`
      : `M${x},${y} h${width - r} a${r},${r} 0 0 1 ${r},${r} v${height - 2 * r} a${r},${r} 0 0 1 -${r},${r} h-${width - r} z`;
  return <path d={path} fill={fill} />;
}

export function EquityChart({ points, ccy, tz, height = 260 }: { points: EquityPoint[]; ccy: string; tz: string; height?: number }) {
  const data = points.map((p) => ({ ...p, ddNeg: -p.drawdown }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={C.blue} stopOpacity={0.22} />
            <stop offset="100%" stopColor={C.blue} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="idx" {...axisProps} tickFormatter={(i: number) => (i === 0 ? 'Start' : `#${i}`)} minTickGap={40} />
        <YAxis {...axisProps} width={64} domain={['auto', 'auto']} tickFormatter={(v: number) => formatMoney(v, ccy, { compact: true })} />
        <Tooltip
          cursor={{ stroke: '#3a4350', strokeWidth: 1 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as EquityPoint;
            return (
              <TipBox
                title={p.kind === 'start' ? 'Starting capital' : p.kind === 'cash' ? 'Deposit / withdrawal' : `After event #${p.idx}`}
                rows={[
                  ['Time', p.time ? formatDateTime(p.time, tz) : '—'],
                  ['Equity', formatMoney(p.equity, ccy)],
                  ['Trading P&L', formatMoney(p.cumTradingPnl, ccy, { sign: true })],
                  ['Drawdown', p.drawdown > 0 ? `${formatMoney(-p.drawdown, ccy)} (${formatPct(-p.drawdownPct)})` : '—'],
                ]}
              />
            );
          }}
        />
        <Area type="monotone" dataKey="equity" stroke={C.blue} strokeWidth={2} fill="url(#eqFill)" dot={false} activeDot={{ r: 4, stroke: '#12151a', strokeWidth: 2 }} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function DrawdownChart({ points, height = 110 }: { points: EquityPoint[]; height?: number }) {
  const data = points.map((p) => ({ idx: p.idx, dd: -p.drawdownPct * 100 }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="idx" hide />
        <YAxis {...axisProps} width={64} tickFormatter={(v: number) => `${formatNum(v, 0)}%`} />
        <Tooltip cursor={{ stroke: '#3a4350' }} content={({ active, payload }) => (active && payload?.length ? <TipBox rows={[['Drawdown', `${formatNum(payload[0].value as number, 2)}%`]]} /> : null)} />
        <Area type="stepAfter" dataKey="dd" stroke={C.neg} strokeWidth={1.5} fill={C.neg} fillOpacity={0.15} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export type BarMetric = 'net' | 'avgR' | 'winRate';

/** Net P&L (or avg R) by group. Every bar's tooltip shows the sample size. */
export function GroupBars({ groups, ccy, metric = 'net', height = 220, horizontal = false, onSelect }: { groups: GroupStats[]; ccy: string; metric?: BarMetric; height?: number; horizontal?: boolean; onSelect?: (key: string) => void }) {
  const data = groups.map((g) => ({ key: g.key, value: metric === 'net' ? g.net : metric === 'avgR' ? g.avgR ?? 0 : (g.winRate ?? 0) * 100, g }));
  const fmt = (v: number) => (metric === 'net' ? formatMoney(v, ccy, { compact: true }) : metric === 'avgR' ? formatR(v, 1) : `${formatNum(v, 0)}%`);
  const tip = ({ active, payload }: { active?: boolean; payload?: { payload: { g: GroupStats } }[] }) => {
    if (!active || !payload?.length) return null;
    const g = payload[0].payload.g;
    return (
      <TipBox
        title={g.key}
        rows={[
          ['Trades', String(g.n)],
          ['Net P&L', formatMoney(g.net, ccy, { sign: true })],
          ['Win rate', formatPct(g.winRate)],
          ['Avg R', formatR(g.avgR)],
          ['Profit factor', formatNum(g.profitFactor)],
        ]}
      />
    );
  };
  const fill = (v: number) => (metric === 'winRate' ? C.blue : v >= 0 ? C.pos : C.neg);
  if (horizontal) {
    const h = Math.max(height, data.length * 30 + 30);
    return (
      <ResponsiveContainer width="100%" height={h}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" {...axisProps} tickFormatter={fmt} />
          <YAxis type="category" dataKey="key" {...axisProps} width={110} tickFormatter={(k: string) => (k.length > 15 ? k.slice(0, 14) + '…' : k)} />
          <ReferenceLine x={0} stroke="#3a4350" />
          <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={tip as never} />
          <Bar dataKey="value" isAnimationActive={false} shape={(p: unknown) => <HRoundedBar {...(p as object)} fill={fill((p as { value: number }).value)} />} onClick={(d: { key?: string }) => d.key && onSelect?.(d.key)} cursor={onSelect ? 'pointer' : undefined} />
        </BarChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="key" {...axisProps} interval={data.length > 10 ? 'preserveStartEnd' : 0} minTickGap={4} tickFormatter={(k: string) => (k.length > 9 ? k.slice(0, 8) + '…' : k)} />
        <YAxis {...axisProps} width={64} tickFormatter={fmt} />
        <ReferenceLine y={0} stroke="#3a4350" />
        <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={tip as never} />
        <Bar dataKey="value" isAnimationActive={false} maxBarSize={44} shape={(p: unknown) => <RoundedBar {...(p as object)} fill={fill((p as { value: number }).value)} />} onClick={(d: { key?: string }) => d.key && onSelect?.(d.key)} cursor={onSelect ? 'pointer' : undefined} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RHistogramChart({ bins, height = 220 }: { bins: HistogramBin[]; height?: number }) {
  const data = bins.map((b) => ({ ...b, value: b.count }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" {...axisProps} interval={1} />
        <YAxis {...axisProps} width={32} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: 'rgba(255,255,255,0.04)' }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const b = payload[0].payload as HistogramBin;
            const range = b.from === -Infinity ? `below ${b.to}R` : b.to === Infinity ? `${b.from}R and above` : `${b.from}R to ${b.to}R`;
            return <TipBox title={range} rows={[['Trades', String(b.count)]]} />;
          }}
        />
        <ReferenceLine x="0R" stroke="#3a4350" />
        <Bar dataKey="value" isAnimationActive={false} shape={(p: unknown) => <RoundedBar {...(p as object)} fill={(p as { payload: HistogramBin }).payload.mid >= 0 ? C.pos : C.neg} />} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RollingChart({ points, metric, height = 200 }: { points: RollingPoint[]; metric: 'winRate' | 'expectancyR'; height?: number }) {
  const data = points.map((p) => ({ n: p.n, v: metric === 'winRate' ? (p.winRate ?? 0) * 100 : p.expectancyR ?? 0, time: p.time }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="n" {...axisProps} tickFormatter={(n: number) => `#${n}`} minTickGap={30} />
        <YAxis {...axisProps} width={44} domain={metric === 'winRate' ? [0, 100] : ['auto', 'auto']} tickFormatter={(v: number) => (metric === 'winRate' ? `${v}%` : formatR(v, 1))} />
        <ReferenceLine y={metric === 'winRate' ? 50 : 0} stroke="#3a4350" strokeDasharray="4 4" />
        <Tooltip
          cursor={{ stroke: '#3a4350' }}
          content={({ active, payload }) =>
            active && payload?.length ? (
              <TipBox title={`Trades ${(payload[0].payload.n as number) - 19}–${payload[0].payload.n}`} rows={[[metric === 'winRate' ? 'Win rate' : 'Expectancy', metric === 'winRate' ? `${formatNum(payload[0].value as number, 1)}%` : formatR(payload[0].value as number)]]} />
            ) : null
          }
        />
        <Line type="monotone" dataKey="v" stroke={metric === 'winRate' ? C.blue : C.aqua} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: '#12151a', strokeWidth: 2 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Cumulative R for two groups (e.g. followed plan vs broke plan) — one axis, two labelled lines. */
export function CumulativeRChart({ series, height = 220 }: { series: { name: string; color: string; values: number[] }[]; height?: number }) {
  const len = Math.max(0, ...series.map((s) => s.values.length));
  const data = Array.from({ length: len + 1 }, (_, i) => {
    const row: Record<string, number | null> = { i };
    for (const s of series) {
      row[s.name] = i === 0 ? 0 : i <= s.values.length ? s.values.slice(0, i).reduce((a, b) => a + b, 0) : null;
    }
    return row;
  });
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="i" {...axisProps} minTickGap={30} tickFormatter={(i: number) => `#${i}`} />
        <YAxis {...axisProps} width={44} tickFormatter={(v: number) => formatR(v, 0)} />
        <ReferenceLine y={0} stroke="#3a4350" />
        <Tooltip
          cursor={{ stroke: '#3a4350' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? <TipBox title={`Trade #${label}`} rows={payload.filter((p) => p.value != null).map((p) => [String(p.name), formatR(p.value as number)] as [string, string])} /> : null
          }
        />
        {series.map((s) => (
          <Line key={s.name} type="monotone" dataKey={s.name} stroke={s.color} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-[11px] text-muted">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
