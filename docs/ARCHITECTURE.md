# TRADE IQ — Architecture

## Decisions (from the setup questions)

| Question | Answer | Consequence |
|---|---|---|
| Account type | Personal capital only | Prop Firm Mode (Phase 4) becomes optional |
| Currency | USD and INR | Per-account currency, one configurable USD/INR rate, base currency for mixed views |
| Platform | MT5 | MT5 report (XLSX / CSV) import preset + generic CSV mapping |
| Hosting | Cloud: Supabase + Vercel | Postgres + Auth + Storage on Supabase, static frontend + serverless functions on Vercel |
| AI provider | Anthropic Claude | Phase 3, called only from a Vercel serverless function holding `ANTHROPIC_API_KEY` |

## System overview

```
Browser (React + TS + Vite + Tailwind + Recharts)
  ├─ src/engine/        deterministic statistics engine (pure TS, unit-tested)
  ├─ src/data/          DataStore interface → SupabaseStore | MemoryStore (demo / local)
  ├─ src/state/         app context, filters, derived analytics
  └─ src/pages, src/ui  screens and components
        │  HTTPS (anon key + user JWT)
        ▼
Supabase
  ├─ Postgres  tables + Row Level Security + RPC functions (save_trades, restore_backup)
  ├─ Auth      email + password
  └─ Storage   private "screenshots" bucket, files under <user_id>/<trade_id>/

Vercel
  ├─ static build of the frontend
  └─ /api/* serverless functions (Phase 3: AI coach; key never reaches the browser)
```

## Database schema (supabase/migrations)

| Table | Purpose | Key constraints |
|---|---|---|
| `accounts` | trading accounts | currency ∈ USD/INR, starting_balance ≥ 0, unique (id, user_id) |
| `cash_flows` | deposits / withdrawals | amount > 0, FK (account_id, user_id) → accounts |
| `instruments` | editable contract specs per user | sizes/values > 0, unique (user_id, symbol) |
| `trades` | parent trading idea | direction, emotion, bias, confidence 1–5 checks; costs ≥ 0; FK (account_id, user_id); unique (account_id, external_id) blocks duplicate broker tickets |
| `executions` | child fills | price > 0, quantity > 0, FK (trade_id, user_id) ON DELETE CASCADE |
| `user_settings` | JSON preferences | one row per user |

Every table has `user_id default auth.uid()`, RLS enabled and forced, and one policy:
`user_id = auth.uid()` for select/insert/update/delete. Composite foreign keys stop a user
from attaching rows to another user's account or trade even if they guess its UUID.
`anon` has no table access. `supabase/tests/rls_test.sql` proves the isolation.

### RPC functions (the write API)

- `save_trades(p_items jsonb)` — atomic upsert of trades with their executions; validates
  that every trade has an entry, exits never exceed entries, and no exit precedes the first entry.
- `restore_backup(p jsonb)` — replaces all of the caller's data in one transaction.

Reads use PostgREST (`select … executions(*)`), paged at 1,000 rows.

## Frontend structure

```
src/
  engine/       types, trade metrics, stats, groups, edge, filters, integrity, time, money,
                instruments, demo generator, backup/CSV, import (parse + mapping)
  data/         store interface, Supabase store, memory store, files, images
  state/        AppContext (data + mutations + UI state), useAnalytics, router (hash routes)
  ui/           kit (buttons, cards, modals…), charts, heatmap, layout, filter bar, tables
  pages/        Dashboard, Journal, TradeEditor, QuickAdd, TradeDetail, Import, Analytics,
                Calendar, EdgeFinder, Accounts, Settings, Login
```

- Hash routing (`#/journal`) so the static build works on any host.
- Secondary pages are lazy-loaded; the dashboard loads first (~0.5 s with 150 demo trades).
- All derived numbers are memoised from the dataset + filters (`useAnalytics`).

## Statistics engine

See [FORMULAS.md](FORMULAS.md). Rules: no AI-generated numbers, every figure traceable to
trades, realized and unrealized never mixed, sample size shown on every breakdown.

## Modes

| Mode | When | Storage |
|---|---|---|
| Demo | Demo toggle on | 150 generated trades in memory, reset on reload |
| Cloud | Supabase env vars set and signed in | Supabase |
| Local | no Supabase configured | browser localStorage + IndexedDB screenshots (export backups!) |

## Phase plan (same database and engine throughout)

| Phase | Adds | Built on |
|---|---|---|
| 1 ✅ | Journal, dashboard, analytics, calendar, Edge Finder, imports, backups | this repo |
| 2 | Rules table, discipline score, mistake detection engine, what-if simulator, tilt screen, decision quality | new `rules` + `overrides` tables; engine modules `mistakes.ts`, `discipline.ts`, `whatif.ts` |
| 3 | `/api/coach` Vercel function → Claude with precomputed stats + JSON schema validation; reports (PDF), chat, development tracker | new `coaching_reports`, `goals` tables |
| 4 | Economic calendar, daily bias notes, Monte Carlo, risk-of-ruin, advanced risk, prop-firm mode (optional), screenshot review | new `news_events`, `bias_notes` tables |
