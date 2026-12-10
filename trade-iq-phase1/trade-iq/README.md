# TRADE IQ — Trading Journal & AI Performance Intelligence System

A personal trading-performance intelligence system for a discretionary trader (XAUUSD, US30, EURUSD, BTC).
It measures process and execution objectively. It never gives buy/sell signals, market predictions or financial advice.

> "Your goal isn't to find more winning trades. Your goal is to become a trader who consistently makes better decisions."

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Core journal, dashboard, analytics, calendar, Edge Finder, MT5/CSV import, backups | ✅ Built and tested |
| 2 | Rules, discipline score, mistake detection, what-if simulator, tilt protection, decision quality | Next |
| 3 | AI Performance Coach (Claude via Vercel function), reports, chat, development tracker | Planned |
| 4 | Economic calendar, bias notes, Monte Carlo, risk of ruin, advanced risk, screenshot review | Planned |

## Phase 1 features

- **Quick-add** (7 fields, mobile bottom sheet, live P&L/R preview) and a **full trade form**: multiple entries/exits (partials, scale-ins), original vs final stop, costs, MAE/MFE, setup, timeframe, HTF bias, emotions, confidence, plan adherence, reflection, timestamped pre-trade checklist, before/after screenshots.
- **Journal**: search, filters, needs-review queue, edit, duplicate, delete with confirmation, trade detail drawer, CSV export.
- **Import**: MT5 report (XLSX/CSV) or any CSV, column mapping, server-time offset, broker-symbol mapping, per-row validation, inline correction, duplicate detection, explicit confirmation.
- **Dashboard**: account summary, 12 KPIs, 12 charts, 7 filters that drive every number.
- **Analytics**: 13 breakdowns with sample sizes and 95% ranges; holding time, risk/reward, MAE/MFE.
- **Trading Calendar**: monthly P&L heatmap with weekly totals.
- **Edge Finder**: best instrument/session/timeframe/setup/weekday/hour/emotion/confidence/bias/holding time, with statistical verdicts — never calls an edge from too little data.
- **Accounts**: USD and INR accounts, deposits/withdrawals tracked apart from trading profit.
- **Settings & Data**: timezone, sessions, FX rate, editable instrument specs, JSON backup/restore, CSV export, data-quality report.
- **Demo mode**: 150 deterministic sample trades across all four instruments.

## Tests

- `npm test` — 61 unit tests for P&L, R, win rate, profit factor, expectancy, drawdown, equity curve, partial executions, position grouping, risk, sessions, timezones (incl. DST), imports, backups and demo integrity.
- `supabase/tests/rls_test.sql` — database checks: atomic saves, validation, cross-user isolation, storage folder isolation, restore, anonymous access denied.

## Docs

- [docs/SETUP.md](docs/SETUP.md) — deploy on Supabase + Vercel (beginner-friendly)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — schema, API, frontend structure, phase plan
- [docs/FORMULAS.md](docs/FORMULAS.md) — every statistic, defined
- `samples/mt5-positions-sample.csv` — sample MT5 report to try the importer
