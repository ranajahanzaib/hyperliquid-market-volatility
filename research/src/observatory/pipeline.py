from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import time
import urllib.request
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import duckdb
import polars as pl

REPO = "Hydromancer/hyperliquid-reservoir"
API = f"https://huggingface.co/api/datasets/{REPO}"
FILES_API = f"{API}/tree"
ROOT = Path(__file__).resolve().parents[3]
RAW = Path(os.getenv("OBSERVATORY_RAW_DIR", ROOT / "data/raw/candles_1m"))
PROCESSED = Path(os.getenv("OBSERVATORY_PROCESSED_DIR", ROOT / "data/processed"))
FIELDS = [
    "minute",
    "coin",
    "dex",
    "asset_class",
    "open",
    "high",
    "low",
    "close",
    "volume",
]


def get_json(url: str):
    req = urllib.request.Request(
        url, headers={"User-Agent": "VolatilityObservatory/0.1 data-ingestion"}
    )
    with urllib.request.urlopen(req, timeout=45) as response:
        return json.load(response)


def revision() -> str:
    return get_json(API)["sha"]


def valid_days(start: date, end: date):
    current = start
    while current <= end:
        yield current
        current += timedelta(days=1)


def download_one(day: date, rev: str, source: dict, allow_cache: bool):
    relative = f"candles_1m/candles_1m_{day.isoformat()}.parquet"
    target = RAW / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    expected_size = source.get("size")
    expected_hash = source.get("lfs", {}).get("oid")
    old_manifest = (
        json.loads((RAW.parent / "manifest.json").read_text())
        if (RAW.parent / "manifest.json").exists()
        else {}
    )
    cached = {entry.get("path"): entry for entry in old_manifest.get("files", [])}.get(
        stored_path(target)
    )
    if (
        allow_cache
        and cached
        and cached.get("revision") == rev
        and target.exists()
        and target.stat().st_size > 1000
    ):
        try:
            check_schema(target)
            digest = sha256(target)
            if expected_size and target.stat().st_size != expected_size:
                raise ValueError("Cached Parquet size does not match source metadata")
            if expected_hash and digest != expected_hash:
                raise ValueError("Cached Parquet digest does not match source metadata")
            return {
                "path": stored_path(target),
                "date": day.isoformat(),
                "bytes": target.stat().st_size,
                "sha256": digest,
                "source_oid": source.get("oid"),
                "revision": rev,
                "cached": True,
            }
        except (OSError, ValueError, pl.exceptions.PolarsError):
            target.unlink(missing_ok=True)
    url = (
        f"https://huggingface.co/datasets/{REPO}/resolve/{rev}/{relative}?download=true"
    )
    temporary = target.with_suffix(".parquet.part")
    if not allow_cache:
        temporary.unlink(missing_ok=True)
    for attempt in range(4):
        try:
            offset = temporary.stat().st_size if temporary.exists() else 0
            headers = {"User-Agent": "VolatilityObservatory/0.1 data-ingestion"}
            if offset:
                headers["Range"] = f"bytes={offset}-"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=120) as response:
                if offset and response.status != 206:
                    offset = 0
                mode = "ab" if offset else "wb"
                with temporary.open(mode) as out:
                    while block := response.read(1024 * 1024):
                        out.write(block)
            if temporary.stat().st_size < 1000:
                raise ValueError("Downloaded file is unexpectedly small")
            if expected_size and temporary.stat().st_size != expected_size:
                raise ValueError(
                    f"Downloaded size {temporary.stat().st_size} does not match source size {expected_size}"
                )
            check_schema(temporary)
            digest = sha256(temporary)
            if expected_hash and digest != expected_hash:
                raise ValueError(
                    "Downloaded Parquet digest does not match source metadata"
                )
            temporary.replace(target)
            return {
                "path": stored_path(target),
                "date": day.isoformat(),
                "bytes": target.stat().st_size,
                "sha256": digest,
                "source_oid": source.get("oid"),
                "revision": rev,
                "cached": False,
            }
        except ValueError:
            temporary.unlink(missing_ok=True)
            if attempt == 3:
                raise
            time.sleep(2**attempt)
        except Exception:
            if attempt == 3:
                temporary.unlink(missing_ok=True)
                raise
            time.sleep(2**attempt)


def stored_path(path: Path) -> str:
    resolved = path.resolve()
    try:
        return str(resolved.relative_to(ROOT))
    except ValueError:
        return str(resolved)


def check_schema(path: Path):
    names = set(pl.scan_parquet(path).collect_schema().names())
    missing = set(FIELDS) - names
    if missing:
        raise ValueError(f"Source file is missing required columns: {sorted(missing)}")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def ingest(start: date, end: date):
    if end < start:
        raise ValueError("--end must be on or after --start")
    rev = revision()
    files = get_json(f"{FILES_API}/{rev}/candles_1m?recursive=true&expand=false")
    available = {entry["path"]: entry for entry in files if entry.get("type") == "file"}
    days = [
        day
        for day in valid_days(start, end)
        if f"candles_1m/candles_1m_{day.isoformat()}.parquet" in available
    ]
    if not days:
        raise ValueError(
            "No source files exist for the selected dates at the resolved dataset revision"
        )
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        old_path = RAW.parent / "manifest.json"
        old_files = (
            json.loads(old_path.read_text()).get("files", [])
            if old_path.exists()
            else []
        )
        old_revisions = {
            entry.get("path"): entry.get("revision") for entry in old_files
        }
        results = list(
            pool.map(
                lambda d: download_one(
                    d,
                    rev,
                    available[f"candles_1m/candles_1m_{d.isoformat()}.parquet"],
                    old_revisions.get(
                        stored_path(
                            RAW / f"candles_1m/candles_1m_{d.isoformat()}.parquet"
                        )
                    )
                    == rev,
                ),
                days,
            )
        )
    manifest = {
        "dataset": REPO,
        "revision": rev,
        "configuration": "candles_1m",
        "schema": FIELDS,
        "files": results,
        "created_at": datetime.now(UTC).isoformat(),
    }
    RAW.parent.joinpath("manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n"
    )
    print(
        f"Downloaded or reused {len(results)} daily files at revision {rev}; {sum(x['bytes'] for x in results):,} bytes"
    )


def validate(lf: pl.LazyFrame) -> pl.LazyFrame:
    minute_dtype = lf.collect_schema()["minute"]
    minute_expr = (
        pl.col("minute").str.to_datetime(time_zone="UTC", strict=False)
        if minute_dtype == pl.String
        else pl.col("minute").cast(pl.Datetime("us", "UTC"), strict=False)
    )
    return lf.with_columns(
        minute_expr,
        *[
            pl.col(c).cast(pl.Float64, strict=False)
            for c in ("open", "high", "low", "close", "volume")
        ],
        pl.col("coin").cast(pl.String),
        pl.col("dex").cast(pl.String),
        pl.col("asset_class").cast(pl.String),
    ).with_columns(
        pl.when(pl.col("minute").is_null())
        .then(pl.lit("invalid_timestamp"))
        .when(
            pl.any_horizontal(
                [
                    ~pl.col(c).is_finite()
                    for c in ("open", "high", "low", "close", "volume")
                ]
            )
        )
        .then(pl.lit("non_finite"))
        .when(
            pl.any_horizontal(
                [pl.col(c) <= 0 for c in ("open", "high", "low", "close")]
            )
        )
        .then(pl.lit("non_positive_price"))
        .when(pl.col("volume") < 0)
        .then(pl.lit("negative_volume"))
        .when(
            (pl.col("high") < pl.max_horizontal("open", "close", "low"))
            | (pl.col("low") > pl.min_horizontal("open", "close", "high"))
        )
        .then(pl.lit("invalid_ohlc"))
        .otherwise(pl.lit("valid"))
        .alias("quality_status")
    )


def process():
    manifest_path = RAW.parent / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(
            "No ingestion manifest. Run `make ingest-sample` first."
        )
    manifest = json.loads(manifest_path.read_text())
    paths = [
        str(Path(f["path"]) if Path(f["path"]).is_absolute() else ROOT / f["path"])
        for f in manifest["files"]
    ]
    lazy = validate(pl.scan_parquet(paths))
    bad = lazy.filter(pl.col("quality_status") != "valid").collect()
    good = (
        lazy.filter(pl.col("quality_status") == "valid")
        .collect()
        .sort(["asset_class", "dex", "coin", "minute"])
    )
    if good.is_empty():
        raise ValueError("All source rows were invalid; no analytical data was written")
    good = good.unique(
        subset=["asset_class", "dex", "coin", "minute"],
        keep="first",
        maintain_order=True,
    )
    grouped = (
        good.with_columns(
            (
                pl.col("asset_class")
                + pl.lit("|")
                + pl.col("dex")
                + pl.lit("|")
                + pl.col("coin")
            ).alias("market_id"),
            pl.col("minute")
            .diff()
            .over(["asset_class", "dex", "coin"])
            .dt.total_minutes()
            .fill_null(0)
            .cast(pl.Int64)
            .alias("gap_minutes"),
        )
        .with_columns(
            pl.when(
                (pl.col("asset_class") != "outcome")
                & (pl.col("gap_minutes") == 1)
                & (pl.col("close").shift(1).over(["asset_class", "dex", "coin"]) > 0)
            )
            .then(
                (
                    pl.col("close")
                    / pl.col("close").shift(1).over(["asset_class", "dex", "coin"])
                ).log()
            )
            .otherwise(None)
            .alias("log_return"),
            pl.when(pl.col("gap_minutes") == 1)
            .then(pl.lit("observed"))
            .when(pl.col("gap_minutes") > 1)
            .then(pl.lit("unknown_gap"))
            .otherwise(pl.lit("coverage_boundary"))
            .alias("status"),
        )
        .with_columns((pl.col("log_return") ** 2).alias("squared_return"))
    )
    metrics = (
        grouped.group_by(["market_id", "asset_class", "dex", "coin"])
        .agg(
            pl.len().alias("observations"),
            pl.col("log_return").count().alias("eligible_returns"),
            pl.col("log_return").std(ddof=1).alias("minute_std"),
            pl.when(pl.col("asset_class").first() != "outcome")
            .then(pl.col("squared_return").sum())
            .otherwise(None)
            .alias("realized_variance"),
            pl.col("gap_minutes")
            .filter(pl.col("gap_minutes") > 1)
            .count()
            .alias("unknown_gaps"),
            pl.col("minute").min().alias("start"),
            pl.col("minute").max().alias("end"),
        )
        .with_columns(
            (
                pl.col("eligible_returns")
                / pl.col("observations").clip(lower_bound=1)
                * 100
            ).alias("eligible_pair_pct"),
            pl.when(
                pl.col("dex").str.to_lowercase().eq("hyperliquid")
                & pl.col("asset_class").is_in(["spot", "perp"])
            )
            .then(pl.col("minute_std") * (525600**0.5))
            .otherwise(None)
            .alias("annualized_volatility"),
        )
    )
    PROCESSED.mkdir(parents=True, exist_ok=True)
    db_path = PROCESSED / "observatory.duckdb"
    db_path.unlink(missing_ok=True)
    conn = duckdb.connect(str(db_path))
    conn.register("candles_frame", grouped)
    conn.register("metrics_frame", metrics.rename({"dex": "venue"}))
    conn.execute("CREATE TABLE candles AS SELECT * FROM candles_frame")
    conn.execute("ALTER TABLE candles ADD COLUMN dataset_revision VARCHAR")
    conn.execute("UPDATE candles SET dataset_revision = ?", [manifest["revision"]])
    conn.execute("CREATE TABLE market_metrics AS SELECT * FROM metrics_frame")
    conn.execute("ALTER TABLE market_metrics ADD COLUMN dataset_revision VARCHAR")
    conn.execute(
        "UPDATE market_metrics SET dataset_revision = ?", [manifest["revision"]]
    )
    conn.execute("CREATE INDEX candles_market_minute ON candles(market_id, minute)")
    conn.close()
    good.write_parquet(PROCESSED / "validated-candles.parquet", compression="zstd")
    bad.write_parquet(PROCESSED / "quarantine.parquet", compression="zstd")
    report = {
        "dataset": manifest["dataset"],
        "revision": manifest["revision"],
        "source_files": len(paths),
        "rows_valid": good.height,
        "rows_quarantined": bad.height,
        "markets": metrics.height,
        "start": str(good["minute"].min()),
        "end": str(good["minute"].max()),
        "gap_policy": "strict clock-time: only exact adjacent one-minute observations; longer gaps remain unknown",
        "annualization": "sample standard deviation of eligible one-minute returns times sqrt(525,600), only for Hyperliquid spot/perpetuals; conditional on observed exact adjacent-minute intervals",
        "asset_classes": sorted(good["asset_class"].unique().to_list()),
        "generated_at": datetime.now(UTC).isoformat(),
    }
    (PROCESSED / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


def main():
    parser = argparse.ArgumentParser(
        description="Ingest and process Reservoir minute candles"
    )
    subs = parser.add_subparsers(dest="command", required=True)
    p = subs.add_parser("ingest")
    p.add_argument("--start", type=date.fromisoformat, required=True)
    p.add_argument("--end", type=date.fromisoformat, required=True)
    subs.add_parser("process")
    args = parser.parse_args()
    if args.command == "ingest":
        ingest(args.start, args.end)
    else:
        process()


if __name__ == "__main__":
    main()
