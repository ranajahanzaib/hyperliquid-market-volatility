# Local API

Default bind: `127.0.0.1:8080`. The API uses read-only DuckDB connections and bounds market/series response sizes.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness and processed-dataset availability |
| GET | `/v1/overview` | Dataset coverage summary and observed-market volatility ranking |
| GET | `/v1/markets?asset_class=perp&venue=hyperliquid&search=BTC&limit=100` | Filtered market list |
| GET | `/v1/series?search=perp%7Chyperliquid%7CBTC&limit=300` | Bounded historical candle/return series |
| GET | `/v1/events?severity=extreme&limit=25&offset=0` | Filtered, paginated causal event results and global sample summary |
| GET | `/v1/correlations?mode=returns&limit=1000` | Bounded exact-timestamp market pair estimates (`returns`, `absolute`, `squared`) |
| GET | `/v1/persistence?mode=absolute_returns&market_id=perp%7Chyperliquid%7CBTC&limit=1` | ACF/PACF, Ljung–Box, and ARCH LM summaries |
| GET | `/v1/regimes?market_id=perp%7Chyperliquid%7CBTC&limit=1000` | Causal historical-percentile hourly regime observations |
| GET | `/v1/estimators?market_id=perp%7Chyperliquid%7CBTC&limit=100` | Gated daily OHLC, realized, downside/upside, bipower, jump, and Yang–Zhang estimates |
| GET | `/v1/forecasts?mode=next_hour&market_id=perp%7Chyperliquid%7CBTC&limit=100` | Historical/EWMA variance baselines, forecast origins, targets, and split membership |
| GET | `/v1/evaluation?mode=next_hour&market_id=perp%7Chyperliquid%7CBTC&limit=100` | Test-only MAE, RMSE, QLIKE, bias, and provenance for eligible baseline forecasts |

When no database or offline result table exists, endpoints respond with HTTP 503 and setup instructions. They do not return demo data. Run `make process` followed by `make research` to build all published sample analyses. Statistical routes expose only precomputed outputs; custom model training and unrestricted SQL are not available.

The API currently omits date filtering, an OpenAPI specification, structured error schemas, caching, rate limits, request cancellation for long-running queries, administrative endpoints, and several additional market, volatility, and research routes.
