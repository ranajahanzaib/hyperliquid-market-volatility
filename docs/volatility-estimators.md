# Volatility estimators

All estimators use only observed candles. Method version: `observatory-research-0.2`.

## Returns

For exactly adjacent minutes, `r_t = ln(close_t / close_{t-1})`. A return is null across any gap longer than one minute, at a market's first observation, and for outcome markets.

## Per-market minute volatility

`market_metrics.minute_std` is the sample standard deviation (ddof = 1) of eligible one-minute returns. Annualized volatility is `minute_std × √525,600`. It is filled only for Hyperliquid spot and perpetual markets. Other venues may have restricted sessions, so they are left null. The value is conditional on observed adjacent minutes and is not a complete clock-time estimate.

## Realized variance

`realized_variance` is `Σ r²` over eligible returns. It is an incomplete sum when minutes are missing. Hourly and daily realized volatility is `√Σ r²` over the window and is not annualized.

## Daily OHLC and jump estimators

Computed by `compute_ohlc_estimators` into `daily_volatility_estimators`, per market and UTC day. The day must have at least 1,200 eligible returns (`coverage_gate`). Otherwise all estimator columns are null.

| Column | Definition |
| --- | --- |
| `close_to_close_volatility` | Sample standard deviation of the day's eligible returns. |
| `downside_realized_volatility` | `√Σ r²` over negative returns. |
| `upside_realized_volatility` | `√Σ r²` over positive returns. |
| `bipower_variation` | `(π/2) Σ \|r_t\| \|r_{t-1}\|` over consecutive returns that are exactly one minute apart. |
| `jump_variation` | `max(RV − BV, 0)` with `RV = Σ r²`. |
| `parkinson_variance` | `ln(H/L)² / (4 ln 2)` from the day's high and low. |
| `garman_klass_variance` | `0.5 ln(H/L)² − (2 ln 2 − 1) ln(C/O)²`. |
| `rogers_satchell_variance` | `ln(H/C) ln(H/O) + ln(L/C) ln(L/O)`. |
| `yang_zhang_volatility` | Yang–Zhang estimator over 5 consecutive UTC days. Every day must pass the coverage gate, and a prior day's close must exist for the overnight term. |

Parkinson, Garman–Klass and Rogers–Satchell values are daily variances, not volatilities. Open is the first observed open and close the last observed close, so the daily range reflects only observed minutes. Because crypto markets trade continuously, the Yang–Zhang overnight term compares consecutive UTC-day boundaries.

## Not yet implemented

Rolling-window matrix, rolling EWMA volatility series, volatility-of-volatility, and multi-interval estimators. Tracked in the open issues.
