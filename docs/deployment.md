# Local container deployment

Build a dataset first with `make build-data`, then launch the API and web app with `make docker-up`. Compose mounts the ignored local `data/` directory read-only into the API and serves the Next.js app on port 3000. The API and web image builds use multi-stage Dockerfiles and run as non-root users. The API health check gates web startup.

To run batch processing in a container, use the optional processor profile:

```bash
docker compose --profile processor run --rm processor process
```

The processor reads the `data/raw/manifest.json` created by ingestion. For ingestion in a container, replace the processor command with the pipeline `ingest --start YYYY-MM-DD --end YYYY-MM-DD` command, then run `process`.

## Backups and refresh

Stop the compose stack before copying the DuckDB file. Back up `data/` as one unit so the raw files, immutable manifest, quarantine report, processed Parquet, and database stay aligned. To refresh, ingest the new date range, process it, stop the API, and restart Compose so the serving process reopens the rebuilt database. Retain the source revision and checksums with each backup.

The container configuration is a local reference deployment. Rate limits, authentication for administrative operations, TLS termination, centralized logs, automated backups, and a rolling atomic database swap are not implemented yet; see [implementation status](implementation-status.md).
