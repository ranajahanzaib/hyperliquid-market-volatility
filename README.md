# Volatility Observatory

Volatility Observatory is a historical market research workspace for Hyperliquid candles. The current implementation includes immutable-source ingestion, OHLCV quality checks, strict clock-time returns, Parquet/DuckDB processing, a read-only Axum API, and a responsive Next.js dashboard. It is research software and does not provide trading signals or investment recommendations.

![Volatility Observatory Market Overview](docs/screenshots/overview.png)

_Market overview for `BTC · hyperliquid` showing annualized strict 1-minute realized volatility, realized variance, observed price series with unknown gaps left blank, highest-volatility market rankings, and dataset coverage._

## Quick start

Requirements: Rust, Cargo, Node.js, pnpm, Python, uv, and Make.

```bash
make setup
make ingest-sample
make process
make dev
```

Open [http://localhost:3000](http://localhost:3000). The sample profile downloads dated source files from 11–17 November 2026. Override the interval with `make ingest SAMPLE_START=2026-11-01 SAMPLE_END=2026-11-07`. The dataset card currently describes a static snapshot ending 17 November 2026; it is not live data.

Downloaded source Parquet files, processed Parquet, manifests, quarantine rows, and the DuckDB database are written beneath `data/`, which is ignored by Git. `make dev` starts the Rust API on `127.0.0.1:8080` and Next.js on port 3000. Set `API_BIND` or `OBSERVATORY_API_URL` to change local addresses.

## Source, attribution, and coverage

Source: [Hydromancer Hyperliquid Reservoir](https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir), configuration `candles_1m`. The ingestion command resolves the current repository revision, downloads only the requested daily Parquet files with bounded concurrency, retries failures, and writes SHA-256 hashes and sizes to `data/raw/manifest.json`.

The source is licensed CC BY 4.0. Attribute Hydromancer, link to [hydromancer.xyz](https://hydromancer.xyz), and link to the [license](https://creativecommons.org/licenses/by/4.0/). The project does not commit the source files.

Minutes without trades are omitted from the source. The current computation only calculates returns across exact adjacent one-minute observations. Longer gaps remain unknown; no synthetic candles or zero returns are inserted. Volatility is a conditional descriptive estimate and must be interpreted with its eligible-pair count. See [dataset methodology](docs/dataset.md) and [missing-minute policy](docs/missing-minute-policy.md).

## Screenshots

| View                                                                                                                                                                                | Preview                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **Daily Volatility Estimators** — Gated UTC daily close-to-close, downside/upside RV, bipower & jump variation, Parkinson, Garman–Klass, Rogers–Satchell, and Yang–Zhang estimates. | ![Daily Volatility Estimators](docs/screenshots/estimators.png)  |
| **Historical Regime Matrix** — Causal historical-percentile volatility regimes across the 40-market research selection.                                                             | ![Historical Regime Matrix](docs/screenshots/regime-heatmap.png) |
| **Volatility Events** — Causal rolling z-score anomaly detection with severity classification and prior baseline context.                                                           | ![Volatility Events](docs/screenshots/events.png)                |
| **Volatility Clustering** — ACF/PACF persistence diagnostics, Ljung–Box Q, and ARCH LM tests on observed returns.                                                                   | ![Volatility Clustering](docs/screenshots/clustering.png)        |
| **Hourly Regimes** — Causal trailing-percentile hourly volatility series with Low, Medium, and High regime bands.                                                                   | ![Hourly Regimes](docs/screenshots/regimes.png)                  |
| **Aligned Correlations** — Exact-timestamp pairwise return, absolute-return, and squared-return correlation matrix.                                                                 | ![Aligned Correlations](docs/screenshots/correlations.png)       |
| **Held-Out Evaluation** — Chronological purged test-split MAE, RMSE, QLIKE, and bias for historical and EWMA baselines.                                                             | ![Held-Out Evaluation](docs/screenshots/evaluation.png)          |

## Architecture

```text
Hugging Face daily Parquet
  → bounded Python downloader and revision/hash manifest
  → Polars validation and strict adjacent-minute feature computation
  → validated/quarantined Parquet and local DuckDB tables
  → read-only Rust Axum API
  → Next.js + TypeScript dashboard with D3 visualizations
```

## Commands

| Command                                       | Action                                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `make setup`                                  | Resolve and install workspace dependencies                                                                |
| `make ingest-sample`                          | Download one week of actual daily source Parquet                                                          |
| `make ingest SAMPLE_START=... SAMPLE_END=...` | Select an inclusive UTC date range                                                                        |
| `make process`                                | Validate, compute strict returns, write Parquet and DuckDB                                                |
| `make research`                               | Build bounded event, correlation, persistence, percentile-regime, estimator, and baseline forecast tables |
| `make detect-anomalies`                       | Build causal rolling z-score events                                                                       |
| `make compute-correlations`                   | Build exact-timestamp pairwise correlation results                                                        |
| `make train-regimes`                          | Build the causal historical-percentile regime baseline                                                    |
| `make compute-volatility`                     | Build gated observed OHLC and jump estimator results                                                      |
| `make dev`                                    | Run Axum API and Next.js dashboard                                                                        |
| `make test`                                   | Run Rust and Python unit tests                                                                            |
| `make lint`                                   | Format/lint Rust, Python, and TypeScript                                                                  |
| `make build`                                  | Build optimized API and Next.js production assets                                                         |

Research outputs are bounded to the 40 most-observed non-outcome markets in the selected build. The event detector uses prior-only rolling baselines; correlations require exact shared timestamps; persistence tests report sample sizes; regime labels use only prior eligible hourly observations; OHLC/jump values remain null unless the daily observed-return gate passes; and historical/EWMA forecasts are evaluated on a purged chronological holdout. These are exploratory results, not a complete market-wide research platform.

## API

See [API reference](docs/api.md). The Axum API exposes health, observed coverage and rankings, filtered markets, bounded series, events, correlations, persistence, percentile regimes, OHLC estimators, forecasts, and held-out evaluation. Research results are precomputed; there is no arbitrary SQL endpoint or public model-training endpoint.

## Methods and current limitations

The current analytics use positive, finite OHLC values, nonnegative volume, and valid OHLC ordering. Composite IDs preserve asset class, venue, and original coin. Outcomes are isolated from regular asset annualization. Strict 1-minute log returns are computed only for exact adjacent observations; sample standard deviation is multiplied by `sqrt(525,600)` for eligible continuous crypto samples. Realized variance is the sum of eligible squared returns and is not presented as complete daily realized volatility.

The current `Volatility`, `Compare`, `Heatmap`, `Events`, `Clustering`, `Regimes`, `Correlations`, `Research lab`, and `Evaluation` sections expose computed sample outputs. Comparison rebases two observed price series; the heatmap shows only available historical percentile-regime classifications. Rust-native resumable ingestion, inactivity and outage inference, alternative gap policies, resampling, complete daily/session coverage guarantees, multi-test adjustments, decay analysis, K-means/Gaussian/Markov regimes, advanced GARCH/HAR-RV models, expanding-window evaluation, full-universe network analysis, admin controls, and production security/monitoring are still incomplete. Their outputs remain explicitly unavailable. Full-scale processing beyond the selected date range has not been benchmarked. See [implementation status](docs/implementation-status.md) and [performance notes](docs/performance.md).

## Layout

```text
apps/web/       Next.js research dashboard
apps/api/       Rust Axum read-only analytics API
research/       Python/Polars ingestion and DuckDB processing
docs/           Architecture, data, methods, API, and status
data/           Ignored source and derived datasets
```

## License & Custom Work

[![Hire me](https://img.shields.io/badge/Open%20to%20work-work%40withrana.com-brightgreen)](mailto:work@withrana.com) [![LinkedIn](https://img.shields.io/badge/LinkedIn-workwithrana-0A66C2?style=flat&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/workwithrana)
[![Upwork](https://img.shields.io/badge/Upwork-Hire%20Me-14A800?style=flat&logo=upwork&logoColor=white)](https://www.upwork.com/freelancers/~01bbcf6edb91a8df5f)
[![Contra](https://img.shields.io/badge/Contra-Hire%20Me-000000?style=flat)](https://contra.com/ranajahanzaib/)

**License:** MIT, see [LICENSE](LICENSE). Free for personal, academic, and commercial use.

**Author:** Rana Jahanzaib

**Need this built for your stack?** Email me what you're working on: work@withrana.com
