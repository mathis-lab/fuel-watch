# Image portfolio-fuel-watch : CLI `fuelwatch` (ingestion) + projet dbt (CronJobs du ns portfolio).
# Contexte = ce dossier (projet uv autonome, uv.lock à côté) :
#   docker build -t portfolio-fuel-watch systems/fuel-watch/app
#   docker run --rm portfolio-fuel-watch fuelwatch --help

FROM python:3.13.17-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.11.32 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
# Dépendances d'abord (cache), versions de uv.lock
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src/ src/
RUN uv sync --frozen --no-dev --no-editable

FROM python:3.13.17-slim
COPY --from=build /app/.venv /app/.venv
COPY dbt/ /app/dbt/
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 \
    FUELWATCH_DBT_DIR=/app/dbt FUELWATCH_ARCHIVE_DIR=/archive
WORKDIR /app
# Le venv doit être construit au même chemin (/app) : ses scripts ont un shebang absolu.
RUN fuelwatch --help > /dev/null && dbt --version
USER 10001:10001
CMD ["fuelwatch", "--help"]
