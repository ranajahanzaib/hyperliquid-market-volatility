# Architecture

```text
Hugging Face daily Parquet files
  → bounded Python download and SHA-256 manifest
  → Polars schema/quality checks and strict adjacent-minute features
  → validated Parquet + local DuckDB tables
  → read-only Rust Axum API
  → Next.js research dashboard
```

Ingestion and batch computation are separate from request handling. The web client requests bounded responses from the local API; it never loads the full raw source into the browser. The database and downloaded Parquet files live outside Git under `data/`.
