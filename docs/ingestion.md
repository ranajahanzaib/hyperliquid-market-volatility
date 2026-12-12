# Ingestion

Ingestion is implemented in `research/src/observatory/pipeline.py` and run with `make ingest` (alias `make ingest-sample`). Source: the `candles_1m` configuration of `Hydromancer/hyperliquid-reservoir` on Hugging Face.

## Steps

1. **Resolve the revision.** The dataset commit SHA is read from the Hugging Face API and pinned for the whole run. Every file URL uses that SHA, never a moving branch.
2. **Discover files.** The `candles_1m` tree is listed at the pinned revision. Files are named `candles_1m/candles_1m_<YYYY-MM-DD>.parquet`.
3. **Select by date.** `--start` and `--end` (UTC dates, inclusive) choose files. Dates without a source file are skipped. If none match, the run fails.
4. **Download with bounded concurrency.** A thread pool of 3 workers downloads files. Only the selected daily files are fetched.
5. **Resume and retry.** Data is written to a `.parquet.part` file. An interrupted download resumes with an HTTP `Range` request. If the server does not answer `206`, the file restarts from zero. Each file gets up to 4 attempts with exponential backoff (1, 2, 4 seconds).
6. **Validate.** A downloaded file must be larger than 1,000 bytes. Its size must match the source size metadata. It must contain all required columns: `minute, coin, dex, asset_class, open, high, low, close, volume`. Its SHA-256 must match the source LFS object id when one is provided. The file is moved to its final path only after these checks pass.
7. **Reuse.** A file already present at the same revision is reused. It is reused only if it passes the same schema, size and digest checks. A file that fails is deleted and downloaded again.
8. **Write the manifest.** `data/raw/manifest.json` records the dataset, revision, configuration, schema, and for each file its path, date, byte size, SHA-256, source object id, revision and whether it was reused.

## Storage locations

| Variable | Default | Purpose |
| --- | --- | --- |
| `OBSERVATORY_RAW_DIR` | `data/raw/candles_1m` | Raw Parquet files. The manifest is written to the parent directory. |
| `OBSERVATORY_PROCESSED_DIR` | `data/processed` | Validated Parquet, quarantine, DuckDB and report. |

Both directories live outside Git.

## Processing

`make validate-data` (aliases `process`, `normalize`) reads the manifest, validates rows lazily with Polars, and writes the outputs described in [data-quality.md](data-quality.md).

## Current limits

- Files are selected only by date range. There are no named ingestion profiles yet.
- Downloads are not streamed into the processing step. Processing collects the selected dates in memory before writing DuckDB (see [performance.md](performance.md)).
- Source files contain many markets. Market filtering happens after reading, because the source does not support market-specific downloads.
