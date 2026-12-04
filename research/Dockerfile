FROM python:3.12-slim
RUN pip install --no-cache-dir uv
WORKDIR /app
COPY research/pyproject.toml research/uv.lock ./
COPY research/src ./src
RUN uv sync --frozen --no-dev
ENV PYTHONPATH=/app/src OBSERVATORY_RAW_DIR=/data/raw/candles_1m OBSERVATORY_PROCESSED_DIR=/data/processed
VOLUME ["/data"]
ENTRYPOINT ["uv", "run", "--no-sync", "python", "-m", "observatory.pipeline"]
