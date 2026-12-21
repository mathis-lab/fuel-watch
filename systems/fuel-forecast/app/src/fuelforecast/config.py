from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration par variables d'environnement (préfixe FUELFORECAST_)."""

    model_config = SettingsConfigDict(env_prefix="FUELFORECAST_", env_file=".env", extra="ignore")

    # Base Fuel Watch (fuel-pg). En cluster : l'URI du Secret fuel-pg-app (rôle propriétaire),
    # qui lit les marts et écrit le schéma forecast.
    database_url: str = "postgresql://fuelwatch:fuelwatch@localhost:5432/fuelwatch"
    # Serveur MLflow du ns (Service fuel-mlflow) ; en local, un dossier `mlruns`.
    mlflow_tracking_uri: str = "file:./mlruns"
    experiment: str = "fuel-watch-j7"
    model_name: str = "fuel-watch-j7"
    # Backtest : origines des `backtest_jours` derniers jours, réentraîné chaque mois.
    backtest_jours: int = 365


def get_settings() -> Settings:
    return Settings()
