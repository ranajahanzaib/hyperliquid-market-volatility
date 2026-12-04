"""Deterministic, offline statistical summaries over processed candle tables."""

from __future__ import annotations

import argparse
import bisect
import math
from datetime import timedelta
from pathlib import Path

import duckdb
import numpy as np
from statsmodels.stats.diagnostic import acorr_ljungbox, het_arch
from statsmodels.tsa.stattools import acf, pacf

ROOT = Path(__file__).resolve().parents[3]
DB_PATH = Path("data/processed/observatory.duckdb")
METHOD_VERSION = "observatory-research-0.2"


def compute_correlations(
    conn: duckdb.DuckDBPyConnection, *, top_markets: int = 40, min_pairs: int = 60
) -> int:
    """Build pairwise measures from exactly aligned, observed return timestamps."""
    if top_markets < 2 or min_pairs < 2:
        raise ValueError("top_markets and min_pairs must be at least two")
    conn.execute(
        """
        CREATE OR REPLACE TABLE correlations AS
        WITH selected AS (
          SELECT market_id FROM market_metrics
          WHERE asset_class <> 'outcome' AND eligible_returns >= ?
          ORDER BY observations DESC, market_id LIMIT ?
        ), aligned AS (
          SELECT a.market_id AS market_a, b.market_id AS market_b,
                 a.minute, a.log_return AS return_a, b.log_return AS return_b
          FROM candles a JOIN candles b
            ON a.minute = b.minute AND a.market_id < b.market_id
          JOIN selected sa ON sa.market_id = a.market_id
          JOIN selected sb ON sb.market_id = b.market_id
          WHERE a.log_return IS NOT NULL AND b.log_return IS NOT NULL
        )
        SELECT market_a, market_b, count(*) AS paired_observations,
               min(minute) AS common_start, max(minute) AS common_end,
               corr(return_a, return_b) AS return_correlation,
               corr(abs(return_a), abs(return_b)) AS absolute_return_correlation,
               corr(return_a * return_a, return_b * return_b) AS squared_return_correlation
        FROM aligned GROUP BY market_a, market_b HAVING count(*) >= ?
        """,
        [min_pairs, top_markets, min_pairs],
    )
    return conn.execute("SELECT count(*) FROM correlations").fetchone()[0]


def compute_events(
    conn: duckdb.DuckDBPyConnection,
    *,
    top_markets: int = 40,
    window_hours: int = 24,
    min_history: int = 600,
    threshold: float = 4.0,
) -> int:
    """Group causal rolling z-score events using only returns before each minute."""
    if top_markets < 1 or window_hours < 1 or min_history < 3 or threshold <= 0:
        raise ValueError("invalid event analysis bounds")
    conn.execute(
        f"""
        CREATE OR REPLACE TABLE volatility_events AS
        WITH selected AS (
          SELECT market_id FROM market_metrics
          WHERE asset_class <> 'outcome' AND eligible_returns >= ?
          ORDER BY observations DESC, market_id LIMIT ?
        ), history AS (
          SELECT c.market_id, c.asset_class, c.dex AS venue, c.coin, c.minute,
                 c.log_return,
                 count(c.log_return) OVER w AS history_returns,
                 avg(c.log_return) OVER w AS history_mean,
                 stddev_samp(c.log_return) OVER w AS history_std
          FROM candles c JOIN selected s USING (market_id)
          WINDOW w AS (
            PARTITION BY c.market_id ORDER BY c.minute
            RANGE BETWEEN INTERVAL '{window_hours} hours' PRECEDING
                  AND INTERVAL 1 MINUTE PRECEDING
          )
        ), scored AS (
          SELECT *, (log_return - history_mean) / history_std AS z_score
          FROM history
          WHERE log_return IS NOT NULL AND history_returns >= ? AND history_std > 1e-12
        ), abnormal AS (
          SELECT * FROM scored WHERE abs(z_score) >= ?
        ), previous AS (
          SELECT *, lag(minute) OVER (PARTITION BY market_id ORDER BY minute) AS prior_event_minute
          FROM abnormal
        ), boundaries AS (
          SELECT *, CASE WHEN prior_event_minute = minute - INTERVAL 1 MINUTE
                         THEN 0 ELSE 1 END AS starts_event
          FROM previous
        ), grouped AS (
          SELECT *, sum(starts_event) OVER (
            PARTITION BY market_id ORDER BY minute ROWS UNBOUNDED PRECEDING
          ) AS event_group
          FROM boundaries
        )
        SELECT market_id, asset_class, venue, coin,
               min(minute) AS event_start, max(minute) AS event_end,
               arg_max(minute, abs(z_score)) AS peak_minute,
               max(abs(z_score)) AS peak_z_score,
               max(abs(log_return)) AS maximum_absolute_return,
               CASE WHEN venue = 'hyperliquid' AND asset_class IN ('perp', 'spot')
                    THEN stddev_samp(log_return) * sqrt(525600.0)
                    ELSE NULL END AS event_annualized_volatility,
               CASE WHEN venue = 'hyperliquid' AND asset_class IN ('perp', 'spot')
                    THEN max(history_std) * sqrt(525600.0)
                    ELSE NULL END AS prior_annualized_volatility,
               min(history_returns) AS minimum_baseline_returns,
               count(*) AS abnormal_minutes,
               CASE WHEN max(abs(z_score)) >= 10 THEN 'extreme'
                    WHEN max(abs(z_score)) >= 8 THEN 'severe'
                    WHEN max(abs(z_score)) >= 6 THEN 'elevated'
                    ELSE 'minor' END AS severity
        FROM grouped
        GROUP BY market_id, asset_class, venue, coin, event_group
        ORDER BY event_start DESC
        """,
        [min_history, top_markets, min_history, threshold],
    )
    return conn.execute("SELECT count(*) FROM volatility_events").fetchone()[0]


def compute_persistence(
    conn: duckdb.DuckDBPyConnection,
    *,
    top_markets: int = 40,
    min_observations: int = 100,
    max_lag: int = 20,
) -> int:
    """Summarize serial dependence for observed returns, |returns| and returns²."""
    if top_markets < 1 or min_observations < 20 or max_lag < 1:
        raise ValueError("invalid persistence analysis bounds")
    markets = conn.execute(
        """SELECT market_id FROM market_metrics
           WHERE asset_class <> 'outcome' AND eligible_returns >= ?
           ORDER BY observations DESC, market_id LIMIT ?""",
        [min_observations, top_markets],
    ).fetchall()
    has_revision = conn.execute(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'candles' AND column_name = 'dataset_revision'"
    ).fetchone()[0] > 0
    revision_sql = "min(dataset_revision)" if has_revision else "NULL"
    conn.execute("DROP TABLE IF EXISTS volatility_persistence")
    conn.execute("""CREATE TABLE volatility_persistence (
        market_id VARCHAR, measure VARCHAR, observations BIGINT, max_lag INTEGER,
        autocorrelation JSON, partial_autocorrelation JSON,
        ljung_box_lag INTEGER, ljung_box_q DOUBLE, ljung_box_p DOUBLE,
        arch_lm_lag INTEGER, arch_lm DOUBLE, arch_lm_p DOUBLE,
        dataset_revision VARCHAR, method_version VARCHAR
    )""")
    for (market_id,) in markets:
        values = conn.execute(
            "SELECT log_return FROM candles WHERE market_id = ? AND log_return IS NOT NULL ORDER BY minute",
            [market_id],
        ).fetchall()
        returns = np.asarray([row[0] for row in values], dtype=np.float64)
        if len(returns) < min_observations or not np.isfinite(returns).all():
            continue
        lag = min(max_lag, max(1, (len(returns) - 1) // 2))
        revision = conn.execute(
            f"SELECT {revision_sql} FROM candles WHERE market_id = ?", [market_id]
        ).fetchone()[0]
        for measure, series in (("returns", returns), ("absolute_returns", np.abs(returns)), ("squared_returns", returns**2)):
            if float(np.var(series)) <= np.finfo(float).eps:
                continue
            correlations = acf(series, nlags=lag, fft=True, adjusted=False)[1:]
            partial = pacf(series, nlags=lag, method="ywm")[1:]
            lb_lag = min(10, lag)
            lb = acorr_ljungbox(series, lags=[lb_lag], return_df=True)
            arch_lag = min(10, max(1, (len(series) - 1) // 5))
            lm, lm_p, _, _ = het_arch(
                series, nlags=arch_lag, ddof=0, result_object=False
            )
            conn.execute(
                "INSERT INTO volatility_persistence VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [market_id, measure, len(series), lag, correlations.tolist(), partial.tolist(),
                 lb_lag, float(lb["lb_stat"].iloc[0]), float(lb["lb_pvalue"].iloc[0]),
                 arch_lag, float(lm), float(lm_p), revision, METHOD_VERSION],
            )
    return conn.execute("SELECT count(*) FROM volatility_persistence").fetchone()[0]


def compute_percentile_regimes(
    conn: duckdb.DuckDBPyConnection,
    *,
    top_markets: int = 40,
    min_hour_returns: int = 30,
    lookback_hours: int = 168,
    min_history: int = 24,
    low_boundary: float = 0.33,
    high_boundary: float = 0.67,
) -> int:
    """Classify hourly realized volatility against strictly prior hourly observations."""
    if (top_markets < 1 or min_hour_returns < 2 or lookback_hours < 2
            or min_history < 2 or not 0 < low_boundary < high_boundary < 1):
        raise ValueError("invalid percentile regime bounds")
    selected = conn.execute(
        """SELECT market_id FROM market_metrics
           WHERE asset_class <> 'outcome' AND eligible_returns >= ?
           ORDER BY observations DESC, market_id LIMIT ?""",
        [min_hour_returns, top_markets],
    ).fetchall()
    ids = [row[0] for row in selected]
    conn.execute("DROP TABLE IF EXISTS regime_probabilities")
    conn.execute("""CREATE TABLE regime_probabilities (
        market_id VARCHAR, hour TIMESTAMP, realized_volatility DOUBLE,
        eligible_returns INTEGER, historical_percentile DOUBLE, regime VARCHAR,
        baseline_observations INTEGER, lookback_hours INTEGER,
        low_boundary DOUBLE, high_boundary DOUBLE, dataset_revision VARCHAR,
        method_version VARCHAR
    )""")
    if not ids:
        return 0
    placeholders = ",".join("?" for _ in ids)
    has_revision = conn.execute(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'candles' AND column_name = 'dataset_revision'"
    ).fetchone()[0] > 0
    revision_sql = "min(dataset_revision)" if has_revision else "NULL"
    hourly = conn.execute(
        f"""SELECT market_id, date_trunc('hour', minute) AS hour,
                   sqrt(sum(squared_return)) AS realized_volatility,
                   count(*) AS eligible_returns, {revision_sql} AS revision
            FROM candles WHERE market_id IN ({placeholders}) AND log_return IS NOT NULL
            GROUP BY market_id, hour HAVING count(*) >= ? ORDER BY market_id, hour""",
        [*ids, min_hour_returns],
    ).fetchall()
    by_market: dict[str, list[tuple]] = {}
    for row in hourly:
        by_market.setdefault(row[0], []).append(row)
    for market_id, rows in by_market.items():
        prior: list[float] = []
        for _, hour, realized_volatility, eligible_returns, revision in rows:
            history = prior[-lookback_hours:]
            if len(history) >= min_history:
                ordered_history = sorted(history)
                lower = bisect.bisect_left(ordered_history, realized_volatility)
                upper = bisect.bisect_right(ordered_history, realized_volatility)
                rank = (lower + upper) / (2 * len(history))
                regime = "low" if rank < low_boundary else "high" if rank > high_boundary else "medium"
                conn.execute(
                    "INSERT INTO regime_probabilities VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    [market_id, hour, realized_volatility, eligible_returns, rank, regime,
                     len(history), lookback_hours, low_boundary, high_boundary, revision, METHOD_VERSION],
                )
            prior.append(float(realized_volatility))
    return conn.execute("SELECT count(*) FROM regime_probabilities").fetchone()[0]


def compute_ohlc_estimators(
    conn: duckdb.DuckDBPyConnection,
    *,
    top_markets: int = 40,
    min_daily_returns: int = 1200,
    yang_zhang_days: int = 5,
) -> int:
    """Build observed OHLC and jump measures; incomplete UTC days remain gated."""
    if top_markets < 1 or min_daily_returns < 2 or yang_zhang_days < 3:
        raise ValueError("invalid OHLC estimator bounds")
    selected = conn.execute(
        """SELECT market_id FROM market_metrics
           WHERE asset_class <> 'outcome' AND eligible_returns >= ?
           ORDER BY observations DESC, market_id LIMIT ?""",
        [min_daily_returns, top_markets],
    ).fetchall()
    ids = [row[0] for row in selected]
    conn.execute("DROP TABLE IF EXISTS daily_volatility_estimators")
    conn.execute("""CREATE TABLE daily_volatility_estimators (
        market_id VARCHAR, day DATE, observed_candles INTEGER, eligible_returns INTEGER,
        coverage_gate BOOLEAN, close_to_close_volatility DOUBLE,
        downside_realized_volatility DOUBLE, upside_realized_volatility DOUBLE,
        bipower_variation DOUBLE, jump_variation DOUBLE, parkinson_variance DOUBLE,
        garman_klass_variance DOUBLE, rogers_satchell_variance DOUBLE,
        yang_zhang_volatility DOUBLE, yang_zhang_window_days INTEGER,
        dataset_revision VARCHAR, method_version VARCHAR
    )""")
    if not ids:
        return 0
    placeholders = ",".join("?" for _ in ids)
    has_revision = conn.execute(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'candles' AND column_name = 'dataset_revision'"
    ).fetchone()[0] > 0
    revision_sql = "min(dataset_revision)" if has_revision else "NULL"
    daily = conn.execute(
        f"""SELECT market_id, CAST(minute AS DATE) AS day, count(*) AS observed_candles,
                   count(log_return) AS eligible_returns, arg_min(open, minute) AS day_open,
                   max(high) AS day_high, min(low) AS day_low, arg_max(close, minute) AS day_close,
                   list(log_return ORDER BY minute) FILTER (WHERE log_return IS NOT NULL) AS returns,
                   list(minute ORDER BY minute) FILTER (WHERE log_return IS NOT NULL) AS return_minutes,
                   {revision_sql} AS revision
            FROM candles WHERE market_id IN ({placeholders})
            GROUP BY market_id, day ORDER BY market_id, day""",
        ids,
    ).fetchall()
    by_market: dict[str, list[tuple]] = {}
    for row in daily:
        by_market.setdefault(row[0], []).append(row)
    for market_id, days in by_market.items():
        output = []
        for i, row in enumerate(days):
            (_, day, observed, eligible, opn, high, low, close, returns, minutes, revision) = row
            gated = eligible >= min_daily_returns
            values = np.asarray(returns or [], dtype=np.float64)
            valid = values[np.isfinite(values)]
            close_vol = float(np.std(valid, ddof=1)) if gated and len(valid) >= 2 else None
            downside = float(np.sqrt(np.sum(np.square(valid[valid < 0])))) if gated else None
            upside = float(np.sqrt(np.sum(np.square(valid[valid > 0])))) if gated else None
            adjacent_products = [
                abs(float(values[j])) * abs(float(values[j - 1]))
                for j in range(1, len(values))
                if minutes[j] - minutes[j - 1] == timedelta(minutes=1)
                and math.isfinite(float(values[j]))
                and math.isfinite(float(values[j - 1]))
            ]
            bipower = (math.pi / 2) * sum(adjacent_products) if gated and adjacent_products else None
            rv = float(np.sum(np.square(valid))) if gated else None
            jump = max(rv - bipower, 0.0) if rv is not None and bipower is not None else None
            if gated and min(opn, high, low, close) > 0:
                log_range = math.log(high / low)
                log_oc = math.log(close / opn)
                parkinson = log_range**2 / (4 * math.log(2))
                garman_klass = 0.5 * log_range**2 - (2 * math.log(2) - 1) * log_oc**2
                rogers_satchell = math.log(high / close) * math.log(high / opn) + math.log(low / close) * math.log(low / opn)
            else:
                parkinson = garman_klass = rogers_satchell = None
            yz = None
            first = i - yang_zhang_days + 1
            if first > 0:
                window = days[first : i + 1]
                candidates = days[first - 1 : i + 1]
                complete = len(window) == yang_zhang_days and all(w[3] >= min_daily_returns for w in window)
                consecutive = len(candidates) == yang_zhang_days + 1 and all(
                    (candidates[j][1] - candidates[j - 1][1]).days == 1
                    for j in range(1, len(candidates))
                )
                if complete and consecutive:
                    overnight = [math.log(window[j][4] / candidates[j][7]) for j in range(yang_zhang_days)]
                    open_close = [math.log(w[7] / w[4]) for w in window]
                    rs = [
                        math.log(w[5] / w[7]) * math.log(w[5] / w[4])
                        + math.log(w[6] / w[7]) * math.log(w[6] / w[4])
                        for w in window
                    ]
                    n = len(window)
                    weight = 0.34 / (1.34 + (n + 1) / (n - 1))
                    variance = float(np.var(overnight, ddof=1)) + weight * float(np.var(open_close, ddof=1)) + (1 - weight) * float(np.mean(rs))
                    yz = math.sqrt(variance) if variance >= 0 else None
            output.append((market_id, day, observed, eligible, gated, close_vol, downside, upside,
                           bipower, jump, parkinson, garman_klass, rogers_satchell, yz,
                           yang_zhang_days, revision, METHOD_VERSION))
        conn.executemany(
            "INSERT INTO daily_volatility_estimators VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            output,
        )
    return conn.execute("SELECT count(*) FROM daily_volatility_estimators").fetchone()[0]


def compute_baseline_forecasts(
    conn: duckdb.DuckDBPyConnection,
    *,
    top_markets: int = 40,
    min_hour_returns: int = 54,
    min_history_hours: int = 24,
    train_fraction: float = 0.7,
    ewma_lambda: float = 0.94,
) -> int:
    """Evaluate historical-mean and EWMA variance forecasts on a purged time split."""
    if (top_markets < 1 or min_hour_returns < 2 or min_history_hours < 2
            or not 0.5 <= train_fraction < 0.9 or not 0 < ewma_lambda < 1):
        raise ValueError("invalid baseline forecast bounds")
    selected = conn.execute(
        """SELECT market_id FROM market_metrics
           WHERE asset_class <> 'outcome' AND eligible_returns >= ?
           ORDER BY observations DESC, market_id LIMIT ?""",
        [min_history_hours * min_hour_returns, top_markets],
    ).fetchall()
    ids = [row[0] for row in selected]
    for table in ("volatility_forecasts", "model_evaluations"):
        conn.execute(f"DROP TABLE IF EXISTS {table}")
    conn.execute("""CREATE TABLE volatility_forecasts (
        market_id VARCHAR, horizon VARCHAR, model VARCHAR, forecast_origin TIMESTAMP,
        target_start TIMESTAMP, target_end TIMESTAMP, forecast_variance DOUBLE,
        realized_variance DOUBLE, training_observations INTEGER, split VARCHAR,
        ewma_lambda DOUBLE, dataset_revision VARCHAR, method_version VARCHAR
    )""")
    conn.execute("""CREATE TABLE model_evaluations (
        market_id VARCHAR, horizon VARCHAR, model VARCHAR, split VARCHAR,
        forecast_count INTEGER, mae DOUBLE, rmse DOUBLE, qlike DOUBLE,
        forecast_bias DOUBLE, train_fraction DOUBLE, min_hour_returns INTEGER,
        ewma_lambda DOUBLE, dataset_revision VARCHAR, method_version VARCHAR
    )""")
    if not ids:
        return 0
    has_revision = conn.execute(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'candles' AND column_name = 'dataset_revision'"
    ).fetchone()[0] > 0
    revision_sql = "min(dataset_revision)" if has_revision else "NULL"
    placeholders = ",".join("?" for _ in ids)
    rows = conn.execute(
        f"""SELECT market_id, date_trunc('hour', minute) AS hour,
                   sum(squared_return) AS realized_variance, count(*) AS eligible_returns,
                   {revision_sql} AS revision
            FROM candles WHERE market_id IN ({placeholders}) AND log_return IS NOT NULL
            GROUP BY market_id, hour HAVING count(*) >= ? ORDER BY market_id, hour""",
        [*ids, min_hour_returns],
    ).fetchall()
    by_market: dict[str, list[tuple]] = {}
    for row in rows:
        by_market.setdefault(row[0], []).append(row)
    forecasts_to_insert = []
    for market_id, observations in by_market.items():
        # Never bridge missing or under-covered hours when defining a target window.
        segments: list[list[tuple]] = []
        for row in observations:
            if not segments or row[1] - segments[-1][-1][1] != timedelta(hours=1):
                segments.append([row])
            else:
                segments[-1].append(row)
        for contiguous in segments:
            values = [float(row[2]) for row in contiguous]
            if len(values) < min_history_hours + 10:
                continue
            ewma = [values[0]]
            for value in values[1:]:
                ewma.append(ewma_lambda * ewma[-1] + (1 - ewma_lambda) * value)
            revision = contiguous[0][4]
            for horizon, window in (("next_hour", 1), ("next_day", 24)):
                target_count = len(values) - window + 1
                if target_count <= min_history_hours:
                    continue
                cutoff = int(target_count * train_fraction)
                if cutoff <= min_history_hours:
                    continue
                for start in range(min_history_hours, target_count):
                    end = start + window
                    # Purge targets crossing the chronological train/test boundary.
                    if start < cutoff < end:
                        continue
                    split = "train" if end <= cutoff else "test"
                    history = values[max(0, start - min_history_hours) : start]
                    baseline = float(np.mean(history)) * window
                    ewma_forecast = float(ewma[start - 1]) * window
                    actual = float(np.sum(values[start:end]))
                    start_time = contiguous[start][1]
                    end_time = contiguous[end - 1][1]
                    origin = start_time - timedelta(hours=1)
                    common = (market_id, horizon, start_time, end_time, actual, split, revision)
                    forecasts_to_insert.append((*common[:2], "historical", origin, *common[2:4], baseline, common[4], len(history), common[5], ewma_lambda, common[6], METHOD_VERSION))
                    forecasts_to_insert.append((*common[:2], "ewma", origin, *common[2:4], ewma_forecast, common[4], start, common[5], ewma_lambda, common[6], METHOD_VERSION))
    if forecasts_to_insert:
        conn.executemany(
            "INSERT INTO volatility_forecasts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            forecasts_to_insert,
        )
    conn.execute("""INSERT INTO model_evaluations
        SELECT market_id, horizon, model, split, count(*) AS forecast_count,
               avg(abs(forecast_variance - realized_variance)) AS mae,
               sqrt(avg(pow(forecast_variance - realized_variance, 2))) AS rmse,
               avg(ln(greatest(forecast_variance, 1e-18)) + realized_variance / greatest(forecast_variance, 1e-18)) AS qlike,
               avg(forecast_variance - realized_variance) AS forecast_bias,
               ?, ?, ?, min(dataset_revision), min(method_version)
        FROM volatility_forecasts WHERE split = 'test'
        GROUP BY market_id, horizon, model, split""", [train_fraction, min_hour_returns, ewma_lambda])
    return conn.execute("SELECT count(*) FROM volatility_forecasts").fetchone()[0]


def main() -> None:
    parser = argparse.ArgumentParser(description="Build offline market research tables")
    parser.add_argument("analysis", choices=("correlations", "events", "persistence", "regimes", "estimators", "forecasts", "all"))
    parser.add_argument("--database", type=Path, default=ROOT / DB_PATH)
    parser.add_argument("--markets", type=int, default=40)
    parser.add_argument("--min-pairs", type=int, default=60)
    parser.add_argument("--event-window-hours", type=int, default=24)
    parser.add_argument("--min-history", type=int, default=600)
    parser.add_argument("--z-threshold", type=float, default=4.0)
    args = parser.parse_args()
    if not args.database.exists():
        raise FileNotFoundError("Run `make process` before offline research.")
    conn = duckdb.connect(str(args.database))
    try:
        if args.analysis in ("correlations", "all"):
            rows = compute_correlations(
                conn, top_markets=args.markets, min_pairs=args.min_pairs
            )
            print(f"Stored {rows:,} aligned pairwise correlations.")
        if args.analysis in ("events", "all"):
            rows = compute_events(
                conn,
                top_markets=args.markets,
                window_hours=args.event_window_hours,
                min_history=args.min_history,
                threshold=args.z_threshold,
            )
            print(f"Stored {rows:,} causal volatility events.")
        if args.analysis in ("persistence", "all"):
            rows = compute_persistence(conn, top_markets=args.markets)
            print(f"Stored {rows:,} volatility persistence summaries.")
        if args.analysis in ("regimes", "all"):
            rows = compute_percentile_regimes(conn, top_markets=args.markets)
            print(f"Stored {rows:,} causal percentile regime observations.")
        if args.analysis in ("estimators", "all"):
            rows = compute_ohlc_estimators(conn, top_markets=args.markets)
            print(f"Stored {rows:,} daily observed OHLC and jump estimator rows.")
        if args.analysis in ("forecasts", "all"):
            rows = compute_baseline_forecasts(conn, top_markets=args.markets)
            print(f"Stored {rows:,} purged out-of-sample baseline forecasts.")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
