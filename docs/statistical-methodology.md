# Statistical methodology

## Volatility persistence

`compute_persistence` writes `volatility_persistence`, one row per market and measure.

- **Measures:** returns, absolute returns, squared returns, computed from eligible one-minute returns in time order.
- **Selection:** top markets by observation count (default 40), excluding outcome markets, with at least `min_observations` (default 100) eligible returns.
- **ACF and PACF:** `statsmodels` `acf` (unadjusted, FFT) and `pacf` (Yule–Walker, `ywm`) up to lag `min(20, (n − 1) / 2)`. Lag 0 is dropped.
- **Ljung–Box:** `acorr_ljungbox` at lag `min(10, max lag)`. The statistic and p-value are stored.
- **ARCH LM:** `het_arch` at lag `min(10, (n − 1) / 5)`. The statistic and p-value are stored.
- A series with near-zero variance is skipped.

Returns are concatenated across gaps, so lags count observed returns, not clock minutes. Treat results as serial dependence among observed returns.

## Correlations

`compute_correlations` writes `correlations`. Pairs of markets are joined on exactly equal timestamps. Only minutes where both markets have an eligible return are used. Three Pearson correlations are stored: returns, absolute returns and squared returns. A pair needs at least `min_pairs` (default 60) paired observations. Selection is the same top-market rule, so the matrix is bounded and not the full market universe. Nothing is forward-filled. Spearman correlation is not yet implemented.

## Multiple testing

p-values are reported per market and per measure without correction. With dozens of markets and three measures, some low p-values are expected by chance. Treat them as descriptive. Corrections are tracked in an open issue.

## Interpretation

Persistence and correlation are statistical associations. They do not show causation. The sample covers a short window, so estimates are noisy and may not hold in other periods.

## Reproducibility

Computations are deterministic and offline. Each output table stores `dataset_revision` and `method_version` (`observatory-research-0.2`). The raw manifest records file checksums.
