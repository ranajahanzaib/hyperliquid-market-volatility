# Data quality

Validation runs in `validate()` and `process()` in `research/src/observatory/pipeline.py`.

## Row validation

Types are normalized first. `minute` becomes a UTC datetime, prices and volume become `Float64`, and identifiers become strings. A value that cannot be cast becomes null. Each row then gets the first matching status from this list:

| Status | Condition |
| --- | --- |
| `invalid_timestamp` | `minute` is null after parsing. |
| `non_finite` | Any of open, high, low, close, volume is NaN, infinite or null. |
| `non_positive_price` | Any of open, high, low, close is zero or negative. |
| `negative_volume` | `volume < 0`. |
| `invalid_ohlc` | `high` is below the maximum of open, close and low, or `low` is above the minimum of open, close and high. |
| `valid` | None of the above. |

Rows that are not `valid` are written with their status to `data/processed/quarantine.parquet`. Valid rows go to `data/processed/validated-candles.parquet`. If every row is invalid, the run stops and writes nothing.

## Market identity

`market_id` is `asset_class|dex|coin`, for example `perp|hyperliquid|BTC`. Original identifiers are preserved. Markets with similar display names are never merged.

## Duplicates

Valid rows are sorted by `asset_class, dex, coin, minute`. When several rows share a market-minute key, the first is kept. Conflicting duplicates are not yet counted separately.

## Gap status

Within each market, the gap to the previous observed minute is stored as `gap_minutes`. The row status is then:

- `observed`: the gap is exactly one minute.
- `unknown_gap`: the gap is longer than one minute.
- `coverage_boundary`: the first observation of a market.

Missing minutes are never classified as inactivity. See [missing-minute-policy.md](missing-minute-policy.md).

## Outcome markets

Markets with `asset_class = outcome` get no log return and no realized variance, because bounded prices make log returns unreliable. They are excluded from all research tables.

## Report

`data/processed/report.json` records the dataset, revision, source file count, valid and quarantined row counts, market count, time range, gap policy, annualization description, asset classes and generation time. Per-market counts of observations, eligible returns, unknown gaps and the share of eligible pairs are stored in the `market_metrics` DuckDB table.

## Limits

Activity coverage is not proof that the source is complete.
