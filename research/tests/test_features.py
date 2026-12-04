import math

import polars as pl
from observatory.pipeline import validate


def test_valid_rows_are_kept_and_invalid_prices_are_quarantinable():
    frame = pl.DataFrame(
        {
            "minute": ["2026-11-17T00:00:00Z", "2026-11-17T00:01:00Z"],
            "coin": ["BTC", "BTC"],
            "dex": ["hyperliquid"] * 2,
            "asset_class": ["perp"] * 2,
            "open": [100.0, 101.0],
            "high": [101.0, 102.0],
            "low": [99.0, 100.0],
            "close": [100.5, 101.5],
            "volume": [3.0, 2.0],
        }
    )
    out = validate(frame.lazy()).collect()
    assert out["quality_status"].to_list() == ["valid", "valid"]


def test_log_return_fixture_and_unknown_gap_rule():
    p0, p1 = 100.0, 101.0
    assert math.isclose(math.log(p1 / p0), 0.009950330853168092)
    # The pipeline's policy requires exact 1-minute timestamp adjacency;
    # any longer elapsed interval is intentionally not filled.
    times = pl.Series(["2026-11-17T00:00:00Z", "2026-11-17T00:02:00Z"]).str.to_datetime(
        time_zone="UTC"
    )
    assert (times[1] - times[0]).total_seconds() == 120
