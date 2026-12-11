# Model evaluation

Implemented by `compute_baseline_forecasts` in `research/src/observatory/research.py`. It writes `volatility_forecasts` and `model_evaluations`.

## Models

Only two baselines exist:

- **historical:** the mean hourly realized variance over the previous `min_history_hours` (default 24) hours, multiplied by the horizon length.
- **ewma:** an exponentially weighted average of hourly realized variance with `λ = 0.94`, using information up to the forecast origin, multiplied by the horizon length.

GARCH-family, HAR-RV and Markov-switching models are not implemented.

## Targets

Realized variance `Σ r²` over the target window, from hourly values:

- `next_hour`: 1 hour.
- `next_day`: the next 24 consecutive hours.

An hour is used only if it has at least `min_hour_returns` (default 54) eligible returns. Series are split into contiguous hourly segments, so no forecast or target window spans a missing or under-covered hour. A segment needs at least 34 hours.

## Split

Per segment and horizon, a chronological split uses the first 70 percent of targets as `train` and the rest as `test`. A target window that crosses the boundary is dropped (purged), so no test target overlaps training data.

## Metrics

Computed on the `test` split only, per market, horizon and model:

- **MAE** and **RMSE** of forecast versus realized variance.
- **QLIKE:** mean of `ln(f) + RV / f`, with `f` floored at `1e-18`.
- **Forecast bias:** mean of forecast minus realized.
- `forecast_count`, split fraction, coverage threshold and λ.

Training rows are stored in `volatility_forecasts` for inspection but are never mixed into the metrics.

## Interpreting results

Comparisons are valid only between models with the same market, horizon, split and period. With roughly one week of data, test sets are small and results are exploratory. No improvement over a baseline is claimed.

## Not yet implemented

Rolling or expanding validation, prediction-interval coverage, convergence tracking, and experiment provenance beyond `dataset_revision` and `method_version`.
