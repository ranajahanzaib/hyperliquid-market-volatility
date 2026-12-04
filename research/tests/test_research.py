import math
from datetime import datetime, timedelta

import duckdb
from observatory.research import (
    compute_baseline_forecasts,
    compute_correlations,
    compute_events,
    compute_ohlc_estimators,
    compute_percentile_regimes,
    compute_persistence,
)


def research_db():
    conn = duckdb.connect(":memory:")
    conn.execute(
        "CREATE TABLE market_metrics(market_id VARCHAR, asset_class VARCHAR, observations BIGINT, eligible_returns BIGINT)"
    )
    conn.execute(
        "CREATE TABLE candles(market_id VARCHAR, asset_class VARCHAR, dex VARCHAR, coin VARCHAR, minute TIMESTAMP, log_return DOUBLE, squared_return DOUBLE)"
    )
    return conn


def test_correlations_use_only_shared_observed_return_minutes():
    conn = research_db()
    base = datetime(2026, 1, 1)
    values = [0.001, -0.002, 0.003, -0.004]
    for market in ("perp|venue|A", "perp|venue|B"):
        conn.execute(
            "INSERT INTO market_metrics VALUES (?, 'perp', 4, 4)", [market]
        )
    for i, value in enumerate(values):
        minute = base + timedelta(minutes=i)
        conn.execute(
            "INSERT INTO candles VALUES ('perp|venue|A', 'perp', 'venue', 'A', ?, ?, ?), ('perp|venue|B', 'perp', 'venue', 'B', ?, ?, ?)" ,
            [minute, value, value**2, minute, value, value**2],
        )
    assert compute_correlations(conn, top_markets=2, min_pairs=4) == 1
    row = conn.execute(
        "SELECT paired_observations, return_correlation FROM correlations"
    ).fetchone()
    assert row[0] == 4
    assert math.isclose(row[1], 1.0, abs_tol=1e-12)


def test_event_detection_uses_prior_window_and_groups_adjacent_spikes():
    conn = research_db()
    market = "perp|hyperliquid|BTC"
    conn.execute("INSERT INTO market_metrics VALUES (?, 'perp', 42, 41)", [market])
    returns = [0.001 if i % 2 == 0 else -0.001 for i in range(40)] + [0.01, -0.01]
    base = datetime(2026, 1, 1)
    for i, value in enumerate(returns):
        conn.execute(
            "INSERT INTO candles VALUES (?, 'perp', 'hyperliquid', 'BTC', ?, ?, ?)",
            [market, base + timedelta(minutes=i), value, value**2],
        )
    assert (
        compute_events(
            conn, top_markets=1, window_hours=1, min_history=30, threshold=4.0
        )
        == 1
    )
    row = conn.execute(
        "SELECT event_start, event_end, abnormal_minutes, severity, minimum_baseline_returns FROM volatility_events"
    ).fetchone()
    assert row[0] == base + timedelta(minutes=40)
    assert row[1] == base + timedelta(minutes=41)
    assert row[2] == 2
    assert row[3] in {"elevated", "severe", "extreme"}
    assert row[4] >= 30


def test_event_detection_rejects_insufficient_history():
    conn = research_db()
    market = "perp|hyperliquid|BTC"
    conn.execute("INSERT INTO market_metrics VALUES (?, 'perp', 3, 3)", [market])
    base = datetime(2026, 1, 1)
    for i, value in enumerate([0.001, -0.001, 0.001]):
        conn.execute(
            "INSERT INTO candles VALUES (?, 'perp', 'hyperliquid', 'BTC', ?, ?, ?)",
            [market, base + timedelta(minutes=i), value, value**2],
        )
    assert (
        compute_events(
            conn, top_markets=1, window_hours=1, min_history=3, threshold=1.0
        )
        == 0
    )


def test_persistence_summaries_include_signed_and_absolute_return_dependence():
    conn = research_db()
    market = "perp|venue|BTC"
    conn.execute("INSERT INTO market_metrics VALUES (?, 'perp', 240, 240)", [market])
    base = datetime(2026, 1, 1)
    rows = []
    for i in range(240):
        value = 0.002 * math.sin(i / 4) + (0.0001 if i % 3 else 0.001)
        rows.append(
            (market, base + timedelta(minutes=i), value, value**2)
        )
    conn.executemany(
            "INSERT INTO candles VALUES (?, 'perp', 'venue', 'BTC', ?, ?, ?)",
            rows,
    )
    assert compute_persistence(conn, min_observations=100, max_lag=10) == 3
    row = conn.execute(
        "SELECT observations, max_lag, json_array_length(autocorrelation), ljung_box_p, method_version FROM volatility_persistence WHERE measure = 'absolute_returns'"
    ).fetchone()
    assert row[0] == 240
    assert row[1] == 10
    assert row[2] == 10
    assert 0 <= row[3] <= 1
    assert row[4].startswith("observatory-research-")


def test_percentile_regimes_only_classify_against_prior_hours():
    conn = research_db()
    market = "perp|venue|BTC"
    conn.execute("INSERT INTO market_metrics VALUES (?, 'perp', 3600, 3600)", [market])
    base = datetime(2026, 1, 1)
    rows = []
    for hour in range(30):
        for minute in range(60):
            value = (0.0001 if hour < 28 else 0.002) * (1 if minute % 2 else -1)
            rows.append(
                (market, base + timedelta(hours=hour, minutes=minute), value, value**2)
            )
    conn.executemany(
                "INSERT INTO candles VALUES (?, 'perp', 'venue', 'BTC', ?, ?, ?)",
                rows,
    )
    rows = compute_percentile_regimes(
        conn, min_hour_returns=30, min_history=24, lookback_hours=48
    )
    assert rows == 6
    first = conn.execute(
        "SELECT hour, baseline_observations, regime FROM regime_probabilities ORDER BY hour LIMIT 1"
    ).fetchone()
    assert first == (base + timedelta(hours=24), 24, "medium")
    last = conn.execute(
        "SELECT historical_percentile, regime FROM regime_probabilities ORDER BY hour DESC LIMIT 1"
    ).fetchone()
    assert last[0] > 0.67
    assert last[1] == "high"


def test_ohlc_estimators_gate_short_days_and_emit_observed_estimates():
    conn = research_db()
    market = "perp|venue|BTC"
    conn.execute("INSERT INTO market_metrics VALUES (?, 'perp', 18, 18)", [market])
    base = datetime(2026, 1, 1)
    rows = []
    for day in range(6):
        count = 2 if day == 2 else 3
        for minute in range(count):
            close = 100 + day + minute * 0.1
            rows.append(
                (
                    market,
                    base + timedelta(days=day, minutes=minute),
                    0.001 * (-1 if minute % 2 else 1),
                    1e-6,
                    close - 0.02,
                    close + 0.05,
                    close - 0.05,
                    close,
                )
            )
    conn.execute("ALTER TABLE candles ADD COLUMN open DOUBLE")
    conn.execute("ALTER TABLE candles ADD COLUMN high DOUBLE")
    conn.execute("ALTER TABLE candles ADD COLUMN low DOUBLE")
    conn.execute("ALTER TABLE candles ADD COLUMN close DOUBLE")
    conn.execute("ALTER TABLE candles ADD COLUMN volume DOUBLE")
    conn.executemany(
        "INSERT INTO candles(market_id, asset_class, dex, coin, minute, log_return, squared_return, open, high, low, close, volume) VALUES (?, 'perp', 'venue', 'BTC', ?, ?, ?, ?, ?, ?, ?, 1)",
        rows,
    )
    assert compute_ohlc_estimators(
        conn, top_markets=1, min_daily_returns=3, yang_zhang_days=3
    ) == 6
    gated, parkinson, gk, rs, bipower = conn.execute(
        "SELECT coverage_gate, parkinson_variance, garman_klass_variance, rogers_satchell_variance, bipower_variation FROM daily_volatility_estimators WHERE day = DATE '2026-01-01'"
    ).fetchone()
    assert gated is True
    assert parkinson > 0
    assert gk is not None
    assert rs is not None
    assert bipower is not None
    assert conn.execute(
        "SELECT coverage_gate, parkinson_variance FROM daily_volatility_estimators WHERE day = DATE '2026-01-03'"
    ).fetchone() == (False, None)
    assert conn.execute(
        "SELECT yang_zhang_volatility FROM daily_volatility_estimators ORDER BY day DESC LIMIT 1"
    ).fetchone()[0] is not None


def test_variance_baselines_use_purged_chronological_test_windows():
    conn = research_db()
    market = "perp|venue|BTC"
    conn.execute("INSERT INTO market_metrics VALUES (?, 'perp', 7776, 7776)", [market])
    base = datetime(2026, 1, 1)
    rows = []
    for hour in range(144):
        amplitude = 0.001 + 0.0002 * (hour // 12)
        for minute in range(54):
            value = amplitude * (1 if minute % 2 else -1)
            rows.append(
                (market, base + timedelta(hours=hour, minutes=minute), value, value**2)
            )
    conn.executemany(
        "INSERT INTO candles VALUES (?, 'perp', 'venue', 'BTC', ?, ?, ?)", rows
    )
    assert compute_baseline_forecasts(conn, top_markets=1) > 0
    eval_rows = conn.execute(
        "SELECT horizon, model, forecast_count, mae, rmse, qlike, forecast_bias FROM model_evaluations ORDER BY horizon, model"
    ).fetchall()
    assert len(eval_rows) == 4
    assert {row[0] for row in eval_rows} == {"next_hour", "next_day"}
    assert {row[1] for row in eval_rows} == {"historical", "ewma"}
    assert all(row[2] > 0 and all(math.isfinite(v) for v in row[3:]) for row in eval_rows)
    overlap = conn.execute(
        """SELECT count(*) FROM (
             SELECT horizon, max(target_end) FILTER (WHERE split='train') AS train_end,
                    min(target_start) FILTER (WHERE split='test') AS test_start
             FROM volatility_forecasts GROUP BY horizon
           ) WHERE train_end >= test_start"""
    ).fetchone()[0]
    assert overlap == 0
