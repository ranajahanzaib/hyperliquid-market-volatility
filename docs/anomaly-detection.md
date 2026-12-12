# Anomaly detection

Implemented by `compute_events` in `research/src/observatory/research.py`, stored in the `volatility_events` table. Run with `make detect-anomalies`.

## Method: causal rolling z-score

For each eligible one-minute return `r_t`, the baseline uses only earlier observed returns:

- Window: the previous `window_hours` (default 24) up to one minute before `t`. The current return is excluded.
- `z_t = (r_t − mean) / std`, using the window's mean and sample standard deviation.

A return is scored only when the baseline has at least `min_history` returns (default 600) and its standard deviation is above `1e-12`. Windows with too little history or zero variance are skipped, never scored as zero.

A return is abnormal when `|z_t| ≥ threshold` (default 4.0).

## Event grouping

Abnormal minutes in the same market that are exactly one minute apart form one event. A gap of more than one minute starts a new event.

## Stored fields

`market_id`, `asset_class`, `venue`, `coin`, `event_start`, `event_end`, `peak_minute`, `peak_z_score`, `maximum_absolute_return`, `event_annualized_volatility`, `prior_annualized_volatility`, `minimum_baseline_returns`, `abnormal_minutes`, `severity`. Annualized values are filled only for Hyperliquid spot and perpetual markets.

`prior_annualized_volatility` is the largest baseline standard deviation seen across the event's abnormal minutes, annualized.

## Severity

Based on the event's peak absolute z-score:

| Severity | Peak \|z\| |
| --- | --- |
| minor | 4 up to 6 |
| elevated | 6 up to 8 |
| severe | 8 up to 10 |
| extreme | 10 or more |

The cutoffs for elevated, severe and extreme are fixed in the query. The base threshold is configurable with `--z-threshold`.

## Scope

Top markets by observation count (default 40), excluding outcome markets, with at least `min_history` eligible returns.

## Limits

- Only the rolling z-score method exists. MAD, percentile, EWMA residual, Isolation Forest and change-point methods are not implemented.
- Events from questionable data are not yet separated from genuine price anomalies. Input rows have already passed [row validation](data-quality.md).
- Returns have heavy tails, so a z-score of 4 is not a probability statement.
