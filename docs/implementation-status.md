# Implementation status

The current build ingests dated `candles_1m` Parquet files at a pinned Hugging Face dataset revision, validates and quarantines bad OHLCV records, computes exact-adjacent-minute log returns and realized variance, and serves local processed tables through a read-only Axum/DuckDB API. Offline research computes causal rolling z-score events, pairwise return/absolute-return/squared-return correlations, serial-dependence summaries, causal hourly percentile-regime observations, gated daily OHLC/jump estimator outputs, and chronological held-out historical/EWMA variance baseline forecasts for a bounded sample of the 40 most-observed non-outcome markets. The dashboard exposes only computed results.

The sample profile downloads 11–17 November 2026. It is deliberately small compared with the complete 112-million-row snapshot. The source snapshot ends 17 November 2026 and does not represent live or current exchange data.

The event detector compares each return against the prior 24 hours, requires 600 baseline returns, flags absolute z-scores of at least 4, and groups adjacent flagged minutes. Correlations use exact common timestamps and require at least 60 paired observations. Persistence analysis reports ACF/PACF, Ljung–Box and ARCH LM statistics for signed, absolute and squared returns. Percentile regimes compare each eligible hourly realized-volatility observation only with up to 168 earlier eligible hours; the first 24 are omitted as warm-up. Each hour requires at least 30 eligible adjacent-minute returns. Daily OHLC estimators require at least 1,200 eligible adjacent-minute returns in that UTC day; bipower/jump variation uses only adjacent eligible return timestamps. Forecast baselines predict next-hour and next-day realized variance from prior eligible hours, require 54 returns per hour, and use a purged 70/30 chronological split. Historical-mean and EWMA test metrics are real but exploratory; no trained GARCH-family models are evaluated. Annualized volatility is populated only for Hyperliquid spot and perpetual series; other venues can have different trading schedules.

The dashboard has working sections for overview, market directory, volatility estimators, normalized two-market comparison, historical regime heatmap, event explorer, persistence diagnostics, percentile regimes, bounded correlation matrix, baseline research forecasts, test metrics, dataset coverage, and methodology. The heatmap contains regime classifications only; blank cells remain unknown/unclassified. Comparison rebases each displayed observed price series to 100 and does not estimate portfolio performance.

## Scope and unavailable analyses

The following methods and capabilities are outside the current implementation and have no result tables:

- Inferred inactivity versus source outages, multi-venue outage evidence, and configurable previous-tick/event-time policies.
- Resampling with partial/synthetic flags and policy sensitivity studies.
- Full OHLC estimator quality/session completeness guarantees, resampling-frequency comparisons, and estimator sensitivity by gap policy.
- Multiple-testing corrections, persistence decay analysis, and confidence-interval adjustments across market universes.
- K-means, Gaussian-mixture and Markov regime models, filtered/smoothed probabilities, regime transitions, clustering, GARCH/HAR-RV models, prediction intervals, rolling/expanding validation, and multi-dataset experiment provenance.
- Full-universe correlations, correlation clustering/network views, and research experiment provenance.
- Administrative ingestion endpoints, rate limits, OpenAPI, production authentication, and operational monitoring.

The interface identifies unavailable outputs explicitly. Missing analyses are not filled with synthetic prices or research values.
