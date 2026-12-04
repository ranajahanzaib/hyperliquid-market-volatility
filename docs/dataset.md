# Dataset and attribution

Primary source: [Hydromancer Hyperliquid Reservoir](https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir), configuration `candles_1m`. The source card describes a dated snapshot containing 1-minute OHLCV bars for perpetual, spot, and outcome markets. It omits minutes without trades, so absence alone does not identify an exchange outage or confirmed inactivity.

The source is licensed CC BY 4.0. Attribute Hydromancer, link to [hydromancer.xyz](https://hydromancer.xyz), and link the [license](https://creativecommons.org/licenses/by/4.0/). The project stores downloaded data under ignored `data/`; it does not commit or redistribute the source files.

The ingestion manifest records the immutable repository revision, date, path, byte count, and SHA-256 digest for every downloaded file. The source repository is a dated snapshot, currently ending on 2026-11-17 according to its dataset card. Ingestion discovers actual files and never hardcodes the card's market counts into analytical results.

## Market identity

`market_id = asset_class|dex|coin`. Original `coin` and `dex` fields are retained. `perp`, `spot`, and `outcome` stay separate; outcome prices are not run through ordinary positive-price crypto annualization.

## Current gap policy

The implemented baseline calculates a log return only when two consecutive observations for the same market are exactly one minute apart. Longer gaps remain `unknown_gap`; no price is forward- or backward-filled. Annualized volatility uses the sample standard deviation of these eligible returns, multiplied by `sqrt(525600)`, only for Hyperliquid perpetual and spot markets. Since this estimator conditions on the available adjacent-minute observations, it is not a coverage-adjusted whole-clock estimator and must be read alongside its eligible-return count and sample coverage. Prediction markets and non-Hyperliquid venues are not assigned this annualization.

Offline research adds causal hourly historical-percentile regimes and serial-dependence summaries over a bounded market sample. Daily OHLC range estimators, downside/upside realized volatility, bipower variation and jump variation are emitted only when the UTC day has at least 1,200 eligible adjacent-minute returns. The Yang–Zhang estimate requires a five-day sequence that passes the same gate plus the preceding close. These filters do not prove session completeness; metrics remain explicitly exploratory.
