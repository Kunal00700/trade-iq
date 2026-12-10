import { useMemo } from 'react';
import { breakdown, getDimension, type DimensionKey } from '../engine/groups';
import { fxRate, formatDuration, formatMoney, formatNum, formatPct, formatR, mean } from '../engine/money';
import { dailyPnl, equityCurve, rHistogram, rolling, type EquityEvent } from '../engine/stats';
import { zonedParts } from '../engine/time';
import { useApp } from '../state/AppContext';
import { navigate } from '../state/router';
import { useAnalytics } from '../state/useAnalytics';
import { DrawdownChart, EquityChart, GroupBars, RHistogramChart, RollingChart } from '../ui/charts';
import { FilterBar } from '../ui/FilterBar';
import { DayHeatmap } from '../ui/Heatmap';
import { Badge, Button, Card, Empty, Money, Notice, PageHeader, RVal, SampleBadge, Stat } from '../ui/kit';
import { confidenceLevel } from '../engine/groups';

export function Onboarding() {
  const { setDemo, kind } = useApp();
  return (
    <div className="mx-auto max-w-xl py-10">
      <Empty icon="wallet" title="Create your first trading account" action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon="plus" onClick={() => navigate('accounts')}>Add account</Button>
          <Button onClick={() => setDemo(true)}>Explore with demo data</Button>
        </div>
      }>
        Trades belong to an account (starting balance + currency), so balances, drawdown and risk % can be calculated. {kind === 'local' && 'Without a Supabase connection, data is kept in this browser only — export backups regularly.'}
      </Empty>
    </div>
  );
}

export function Dashboard() {
  const { ds, filters, setFilters, openTrade } = useApp();
  const a = useAnalytics();
  const { ccy, summary: s, closed, account, filtered } = a;
  const tz = ds.settings.timezone;
  const today = zonedParts(new Date(), tz).dateKey;

  // Equity curve responds to every filter. With trade-level filters, cash flows are left out.
  const curve = useMemo(() => {
    let start = account.startingBalance;
    if (filters.from) {
      const before = account.curve.points.filter((p) => p.time && zonedParts(p.time, tz).dateKey < filters.from);
      if (before.length) start = before[before.length - 1].equity;
    }
    const ids = new Set(a.accounts.map((x) => x.id));
    const ccyOf = new Map(ds.accounts.map((x) => [x.id, x.currency]));
    const cash: EquityEvent[] = a.tradeFiltered
      ? []
      : ds.cashFlows
          .filter((c) => ids.has(c.accountId))
          .filter((c) => {
            const k = zonedParts(c.occurredAt, tz).dateKey;
            return (!filters.from || k >= filters.from) && (!filters.to || k <= filters.to);
          })
          .map((c) => ({ time: c.occurredAt, kind: 'cash' as const, amount: (c.type === 'deposit' ? 1 : -1) * c.amount * (fxRate(ccyOf.get(c.accountId)!, ccy, ds.settings.fxRates) ?? NaN) }));
    const trades: EquityEvent[] = closed.map((m) => ({ time: m.closedAt as string, amount: m.net as number, kind: 'trade' as const, tradeId: m.id }));
    return equityCurve(start, [...trades, ...cash]);
  }, [account, closed, a.accounts, a.tradeFiltered, ds.cashFlows, ds.accounts, ds.settings.fxRates, filters.from, filters.to, ccy, tz]);

  const days = useMemo(() => dailyPnl(closed), [closed]);
  const dims = (k: DimensionKey) => breakdown(filtered, getDimension(k, ds.settings, ds.accounts));
  const bySymbol = useMemo(() => dims('symbol'), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const bySession = useMemo(() => dims('session'), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const byWeekday = useMemo(() => dims('weekday'), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const byHour = useMemo(() => dims('hour'), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const bySetup = useMemo(() => dims('setup'), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const byBias = useMemo(() => dims('bias'), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const hist = useMemo(() => rHistogram(closed), [closed]);
  const roll = useMemo(() => rolling(closed, 20), [closed]);

  if (!ds.accounts.length) return <Onboarding />;

  const wins = closed.filter((m) => m.outcome === 'win');
  const losses = closed.filter((m) => m.outcome === 'loss');
  const rate = fxRate('USD', 'INR', ds.settings.fxRates);
  const nTag = (n: number) => <SampleBadge n={n} level={confidenceLevel(n)} />;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={
          <>
            {s.trades} closed trades{account.openTrades ? ` · ${account.openTrades} open` : ''} · values in {ccy}
            {a.mixedCurrency && rate ? ` · INR accounts converted at 1 USD = ₹${formatNum(rate, 2)} (Settings)` : ''}
          </>
        }
      />
      <FilterBar />

      {/* Account summary */}
      <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Starting balance" value={formatMoney(account.startingBalance, ccy)} sub={`${a.accounts.length} account${a.accounts.length === 1 ? '' : 's'}`} />
        <Stat label="Current balance" value={formatMoney(account.currentBalance, ccy)} sub="Realized only" />
        <Stat label="Current equity" value={formatMoney(account.currentEquity, ccy)} sub={account.openTrades ? `${account.openTrades} open · not marked to market` : 'No open trades'} hint="No live price feed: open-trade P&L is not included." />
        <Stat label="Total net P&L" value={<Money value={account.realizedNet} ccy={ccy} />} sub="After all costs" />
        <Stat label="Total return" value={<span className={account.returnPct != null && account.returnPct >= 0 ? 'text-pos-text' : 'text-neg-text'}>{formatPct(account.returnPct, 2, { sign: true })}</span>} sub="On starting balance + deposits" />
        <Stat label="Max drawdown" value={<span className="text-neg-text">{formatPct(-account.maxDrawdownPct, 2)}</span>} sub={formatMoney(-account.maxDrawdown, ccy)} />
        <Stat label="Current drawdown" value={account.currentDrawdown > 0 ? <span className="text-neg-text">{formatPct(-account.currentDrawdownPct, 2)}</span> : <span className="text-muted">0.00%</span>} sub={account.currentDrawdown > 0 ? formatMoney(-account.currentDrawdown, ccy) : 'At equity high'} />
        <Stat label="Highest equity" value={formatMoney(account.highestEquity, ccy)} />
        <Stat label="Deposits" value={formatMoney(account.deposits, ccy)} />
        <Stat label="Withdrawals" value={formatMoney(account.withdrawals, ccy)} />
      </div>
      {a.tradeFiltered && <Notice className="mb-3">Account balances above ignore instrument / setup / session / direction / timeframe filters. KPIs and charts below use every filter.</Notice>}
      {account.openRealizedPartials !== 0 && (
        <Notice className="mb-3">
          Open trades have {formatMoney(account.openRealizedPartials, ccy, { sign: true })} realized from partial exits. It is counted when the trade fully closes, so realized and unrealized P&L are never mixed.
        </Notice>
      )}

      {/* KPIs */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
        <Stat label="Win rate" value={formatPct(s.winRate)} sub={`${s.wins}W · ${s.losses}L · ${s.breakevens} BE`} hint="Wins ÷ (wins + losses). Breakevens excluded." />
        <Stat label="Profit factor" value={formatNum(s.profitFactor)} sub="Gross profit ÷ gross loss" />
        <Stat label="Avg win" value={<Money value={s.avgWin} ccy={ccy} />} sub={s.payoffRatio != null ? `Payoff ${formatNum(s.payoffRatio)}×` : undefined} />
        <Stat label="Avg loss" value={<Money value={s.avgLoss} ccy={ccy} />} />
        <Stat label="Average R" value={<RVal value={s.avgR} />} sub={`${s.rCount} trades with a stop`} />
        <Stat label="Expectancy" value={<Money value={s.expectancy} ccy={ccy} />} sub="Net P&L per trade" />
        <Stat label="Best trade" value={<button className="hover:underline" onClick={() => s.best && openTrade(s.best.id)}><Money value={s.best?.net} ccy={ccy} /></button>} sub={s.best ? `${s.best.symbol} · ${formatR(s.best.rMultiple)}` : undefined} />
        <Stat label="Worst trade" value={<button className="hover:underline" onClick={() => s.worst && openTrade(s.worst.id)}><Money value={s.worst?.net} ccy={ccy} /></button>} sub={s.worst ? `${s.worst.symbol} · ${formatR(s.worst.rMultiple)}` : undefined} />
        <Stat label="Longest win streak" value={s.longestWinStreak} />
        <Stat label="Longest loss streak" value={s.longestLossStreak} />
        <Stat label="Total trades" value={s.trades} sub={s.trades < 30 ? 'LOW CONFIDENCE sample' : 'Closed trades'} />
        <Stat label="Total costs" value={formatMoney(-s.totalCosts, ccy)} sub="Commission, swap, fees" />
      </div>

      {s.trades === 0 ? (
        <Empty icon="analytics" title="No closed trades match these filters" action={<Button onClick={() => navigate('journal')}>Open journal</Button>}>
          Log a trade or clear the filters to see charts.
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Card className="lg:col-span-2" title="1 · Equity curve" subtitle={a.tradeFiltered ? 'Filtered trades only — deposits/withdrawals excluded' : 'Closed trades + deposits/withdrawals. Drawdown below.'} actions={nTag(s.trades)}>
            <EquityChart points={curve.points} ccy={ccy} tz={tz} />
            <DrawdownChart points={curve.points} />
          </Card>
          <Card title="2 · Daily P&L calendar" subtitle="By local close date" actions={<Button size="sm" variant="ghost" onClick={() => navigate('calendar')}>Full calendar</Button>}>
            <DayHeatmap days={days} todayKey={today} ccy={ccy} onSelect={(k) => navigate('journal', { day: k })} />
          </Card>
          <Card title="3 · P&L by instrument" actions={nTag(s.trades)}>
            <GroupBars groups={bySymbol} ccy={ccy} onSelect={(k) => setFilters({ ...filters, symbol: k })} />
          </Card>
          <Card title="4 · P&L by session" subtitle="Session of the entry (UTC windows in Settings)">
            <GroupBars groups={bySession} ccy={ccy} onSelect={(k) => setFilters({ ...filters, session: k })} />
          </Card>
          <Card title="5 · P&L by weekday" subtitle={`Entry day in ${tz}`}>
            <GroupBars groups={byWeekday} ccy={ccy} />
          </Card>
          <Card title="6 · P&L by trading hour" subtitle={`Entry hour in ${tz}`}>
            <GroupBars groups={byHour} ccy={ccy} />
          </Card>
          <Card title="7 · P&L by setup">
            <GroupBars groups={bySetup} ccy={ccy} horizontal onSelect={(k) => setFilters({ ...filters, setup: k })} />
          </Card>
          <Card title="8 · R-multiple distribution" subtitle={`${s.rCount} trades with a stop loss · 0.5R bins`}>
            <RHistogramChart bins={hist} />
          </Card>
          <Card title="9 · Rolling 20-trade win rate" subtitle={roll.length ? 'Dashed line = 50%' : undefined}>
            {roll.length ? <RollingChart points={roll} metric="winRate" /> : <Empty icon="trend" title="Needs 20 closed trades">Rolling windows start at trade #20.</Empty>}
          </Card>
          <Card title="10 · Rolling 20-trade expectancy" subtitle={roll.length ? 'Average R of the last 20 trades · dashed line = 0R' : undefined}>
            {roll.length ? <RollingChart points={roll} metric="expectancyR" /> : <Empty icon="trend" title="Needs 20 closed trades">Rolling windows start at trade #20.</Empty>}
          </Card>
          <Card title="11 · Winners vs losers">
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Winners', rows: wins, tone: 'pos' as const },
                { label: 'Losers', rows: losses, tone: 'neg' as const },
              ].map((g) => {
                const nets = g.rows.map((m) => m.net as number);
                const rs = g.rows.filter((m) => m.rMultiple != null).map((m) => m.rMultiple as number);
                const hold = mean(g.rows.filter((m) => m.holdingMinutes != null).map((m) => m.holdingMinutes as number));
                return (
                  <div key={g.label} className="rounded-lg border border-line bg-panel2 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <Badge tone={g.tone}>{g.label}</Badge>
                      <span className="num text-xs text-dim">{g.rows.length} trades</span>
                    </div>
                    <dl className="num space-y-1 text-xs">
                      <Row k="Total" v={<Money value={nets.reduce((x, y) => x + y, 0)} ccy={ccy} />} />
                      <Row k="Average" v={<Money value={mean(nets)} ccy={ccy} />} />
                      <Row k="Average R" v={<RVal value={mean(rs)} />} />
                      <Row k="Avg holding" v={formatDuration(hold)} />
                    </dl>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-line" aria-label="Share of winners vs losers">
              <div className="bg-pos" style={{ width: `${(wins.length / Math.max(1, wins.length + losses.length)) * 100}%` }} />
              <div className="w-[2px] bg-panel" />
              <div className="flex-1 bg-neg" />
            </div>
          </Card>
          <Card title="12 · With vs against HTF bias" subtitle="Average R by bias alignment">
            <GroupBars groups={byBias} ccy={ccy} metric="avgR" />
            <div className="mt-2 space-y-1">
              {byBias.map((g) => (
                <div key={g.key} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted">{g.key}</span>
                  <span className="flex items-center gap-2">
                    <Money value={g.net} ccy={ccy} compact />
                    <SampleBadge n={g.n} level={g.confidence} />
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-dim">{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
