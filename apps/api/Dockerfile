FROM rust:slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends cmake g++ pkg-config && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY apps/api ./apps/api
RUN cargo build --release -p observatory-api

FROM debian:stable-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libstdc++6 && rm -rf /var/lib/apt/lists/* \
    && groupadd --system observatory && useradd --system --gid observatory --home-dir /nonexistent observatory
WORKDIR /app
COPY --from=builder /build/target/release/observatory-api /app/observatory-api
USER observatory
ENV API_BIND=0.0.0.0:8080 OBSERVATORY_DB=/data/processed/observatory.duckdb
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD curl --fail http://127.0.0.1:8080/health || exit 1
ENTRYPOINT ["/app/observatory-api"]
