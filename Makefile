SHELL := /bin/sh
SAMPLE_START ?= 2026-11-11
SAMPLE_END ?= 2026-11-17

.PHONY: setup ingest ingest-sample validate-data process normalize compute-volatility detect-anomalies compute-correlations train-regimes research build-data dev test lint benchmark build docker-up docker-down

export UV_CACHE_DIR ?= .cache/uv

setup:
	uv sync --project research
	cd apps/web && pnpm install --frozen-lockfile
	cargo fetch

ingest:
	PYTHONPATH=research/src uv run --project research python -m observatory.pipeline ingest --start $(SAMPLE_START) --end $(SAMPLE_END)

ingest-sample:
	$(MAKE) ingest

validate-data:
	PYTHONPATH=research/src uv run --project research python -m observatory.pipeline process

process:
	$(MAKE) validate-data

normalize:
	$(MAKE) validate-data

compute-volatility:
	PYTHONPATH=research/src uv run --project research python -m observatory.research estimators

detect-anomalies:
	PYTHONPATH=research/src uv run --project research python -m observatory.research events

compute-correlations:
	PYTHONPATH=research/src uv run --project research python -m observatory.research correlations

train-regimes:
	PYTHONPATH=research/src uv run --project research python -m observatory.research regimes

research:
	PYTHONPATH=research/src uv run --project research python -m observatory.research all

build-data:
	$(MAKE) ingest-sample
	$(MAKE) validate-data
	$(MAKE) research

dev:
	@set -eu; cargo run -p observatory-api & api=$$!; trap 'kill $$api 2>/dev/null || true' EXIT INT TERM; cd apps/web; pnpm dev

test:
	cargo test --workspace
	uv run --project research pytest

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	uv run --project research ruff check research/src research/tests
	cd apps/web && pnpm lint

benchmark:
	@echo "No benchmark run is published yet; see docs/performance.md."

build:
	cargo build --workspace --release
	cd apps/web && pnpm build

docker-up:
	docker compose up --build

docker-down:
	docker compose down
