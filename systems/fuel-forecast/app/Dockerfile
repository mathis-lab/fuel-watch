# Image portfolio-fuel-forecast : CLI `fuelforecast` (CronJob du ns portfolio).
# Contexte = ce dossier (projet uv autonome, uv.lock à côté) :
#   docker build -t portfolio-fuel-forecast systems/fuel-forecast/app
#   docker run --rm portfolio-fuel-forecast fuelforecast --help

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
# LightGBM est lié à OpenMP (libgomp), absent de l'image slim.
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/.venv /app/.venv
# GIT_PYTHON_REFRESH : MLflow cherche git pour taguer les runs ; absent de l'image, sans bruit.
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 MLFLOW_DISABLE_AGENT_HINT=1 GIT_PYTHON_REFRESH=quiet
WORKDIR /app
# Le venv doit être construit au même chemin (/app) : ses scripts ont un shebang absolu.
RUN fuelforecast --help > /dev/null && python -c "import lightgbm"
USER 10001:10001
CMD ["fuelforecast", "--help"]
