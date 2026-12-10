# TRADE IQ — Statistics formulas

Every number in the app comes from `src/engine/` (pure TypeScript, no randomness, no AI).
Unit tests with known inputs and expected outputs live in `src/engine/__tests__/`.

## Trade = one trading idea

A trade is a parent record with any number of child **executions** (entries and exits).
Partial closes and scale-ins are grouped into one trade; statistics never count them as separate trades.

| Quantity | Formula |
|---|---|
| Entry quantity `Qin` | Σ quantity of entry executions |
| Exit quantity `Qout` | Σ quantity of exit executions |
| Average entry | Σ(price × qty) ÷ Qin over entries (quantity-weighted) |
| Average exit | Σ(price × qty) ÷ Qout over exits |
| Status | `closed` when Qout = Qin; `open` when Qout < Qin; `invalid` when Qout > Qin, no entry, a price/qty ≤ 0, or an exit before the first entry |
| Opened / closed at | first entry time / last exit time (closed trades only) |

## P&L

`sign` = +1 for long, −1 for short. `cs` = instrument contract size.

| Quantity | Formula |
|---|---|
| Realized gross P&L (quote ccy) | sign × (Σ exit price×qty − avgEntry × Qout) × cs |
| Gross P&L (account ccy) | quote P&L × FX(quote→account). If the trade was imported with a broker-reported profit, that value is used instead. |
| Costs | \|commission\| + \|fees\| + \|slippage\| − swap (swap is signed as the broker reports it; negative = paid) |
| Net P&L | gross − costs |
| Open trades | Realized P&L from partial exits is shown separately ("open realized") and enters statistics only when the trade is fully closed. Unrealized P&L is never estimated (no price feed). |

## Risk and R

| Quantity | Formula |
|---|---|
| Planned risk (R denominator) | Σ over entries of max(0, distance from entry to **original** stop) × qty × cs, converted to account ccy |
| Actual risk | same, using the **final** stop; 0 if the stop was trailed into profit |
| Risk increased | actual risk > planned risk (stop moved further away) |
| R-multiple | net P&L ÷ planned risk (undefined without a stop loss) |
| Risk % | planned risk ÷ account balance just before the first entry (starting balance + cash flows + net P&L of trades closed before that moment) |
| Planned RR | \|take profit − avgEntry\| ÷ \|avgEntry − original stop\| |
| Achieved RR | sign × (avgExit − avgEntry) ÷ \|avgEntry − original stop\| (price-based, before costs) |
| MAE (R) | adverse distance from avgEntry to the worst price ÷ stop distance |
| MFE (R) | favourable distance from avgEntry to the best price ÷ stop distance |

## Outcome

- With a stop: **win** if R > breakeven band (default 0.05R), **loss** if R < −band, otherwise **breakeven**.
- Without a stop: sign of net P&L.

## Portfolio KPIs (closed trades only)

| KPI | Formula |
|---|---|
| Win rate | wins ÷ (wins + losses). Breakevens are excluded and shown separately. |
| Profit factor | Σ net of winners ÷ \|Σ net of losers\| (∞ when there are no losers) |
| Average win / loss | mean net of winners / losers |
| Payoff ratio | average win ÷ \|average loss\| |
| Expectancy | total net P&L ÷ number of closed trades |
| Average R | mean R over trades that have a stop loss |
| Streaks | consecutive wins / losses ordered by close time; a breakeven ends both streaks |
| Rolling 20 | win rate and average R of each window of 20 consecutive closed trades |

## Equity and drawdown

- Equity starts at the sum of starting balances (converted to the display currency).
- Events are processed in time order: closed-trade net P&L and deposits/withdrawals.
- **Deposits and withdrawals move the running peak by the same amount**, so they never create or hide a drawdown.
- Drawdown = peak − equity; drawdown % = drawdown ÷ peak. Max and current drawdown are reported.
- Highest equity = largest equity value reached.
- Return % = total net trading P&L ÷ (starting balance + deposits) — simple return on contributed capital.
- Current equity = current balance, because open positions are not marked to market.

## Currencies

- Each account has one currency (USD or INR). Instrument P&L is in the instrument's quote currency (USD for XAUUSD, US30, EURUSD, BTCUSD) and converted with the rate in Settings (`1 USD = x INR`).
- Views of a single account use that account's currency. Views that mix USD and INR accounts convert to the base currency and say so on screen.
- R-multiples are currency-independent.

## Sessions and time

- Everything is stored in UTC.
- Session = the first configured UTC window containing the **entry** time (defaults: Asia 00–07, London 07–12, New York 12–21 UTC; anything else is Off-hours).
- Weekday, hour and calendar day use the timezone in Settings (default Asia/Kolkata). Calendar days use the **close** time; weekday/hour analysis uses the **entry** time.

## Sample size and edge

| Sample | Label |
|---|---|
| n < 10 | Not enough data — no conclusion |
| 10 ≤ n < 30 | LOW CONFIDENCE |
| 30 ≤ n < 100 | Moderate sample |
| n ≥ 100 | Large sample |

- 95% range of average R = mean ± t(0.975, n−1) × sd ÷ √n (Student t; above 30 degrees of freedom the next-lower table value is used, which is slightly conservative).
- **Supported edge**: n ≥ 30 and the whole 95% range is above 0R. **Supported leak**: n ≥ 30 and the whole range is below 0R. Otherwise **inconclusive**.
- **Consistent**: with 20+ trades, the older half and the newer half have average R with the same sign.
- A "best" group is only named when it has at least the minimum sample set in Settings (default 20).
- Max drawdown of a group = the largest fall of that group's cumulative R curve.
