# Regime detection

Regimes describe volatility conditions only. They do not describe bull or bear markets and say nothing about price direction.

## Implemented: historical percentile regimes

`compute_percentile_regimes` in `research/src/observatory/research.py` writes the `regime_probabilities` table. Run with `make train-regimes`.

1. Per market, compute hourly realized volatility `√Σ r²` over eligible one-minute returns.
2. Keep hours with at least `min_hour_returns` (default 30) eligible returns.
3. For each hour, take up to `lookback_hours` (default 168) earlier eligible hours as the baseline. The current hour and later hours are never used.
4. Require at least `min_history` (default 24) baseline hours. Earlier hours are omitted as warm-up.
5. The percentile rank is `(count below + count equal) / (2 × baseline size)`, so ties use the mid-rank.
6. Classify:
   - `low` if the rank is below 0.33.
   - `high` if the rank is above 0.67.
   - `medium` otherwise.

Boundaries and lookback are configurable in the function. Each row stores the volatility, percentile, regime, baseline size, boundaries, lookback, dataset revision and method version. Hours that fail the coverage requirement are left unclassified. They are not filled.

Because every classification uses only earlier hours, it is free of look-ahead bias and can be read as a real-time signal.

## Not yet implemented

K-means, Gaussian mixture and Markov regime-switching models, filtered versus smoothed probabilities, regime transitions and duration statistics. Smoothed probabilities will use later observations when added, and must be labeled retrospective.

## Limits

- Percentile regimes are relative to each market's own short history. With a one-week sample, "high" means high versus the preceding week.
- The output has no probabilities. Despite the table name, `historical_percentile` is a rank, not a model probability.
