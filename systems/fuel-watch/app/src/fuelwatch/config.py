from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration par variables d'environnement (préfixe FUELWATCH_)."""

    model_config = SettingsConfigDict(env_prefix="FUELWATCH_", env_file=".env", extra="ignore")

    # libpq / psycopg. En cluster : l'URI du Secret fuel-pg-app généré par CloudNativePG.
    database_url: str = "postgresql://fuelwatch:fuelwatch@localhost:5432/fuelwatch"
    # Archive brute : fichiers annuels et quotidiens, gardés pour toujours (le serveur ne garde
    # les fichiers du jour que 30 jours).
    archive_dir: Path = Path("archive")
    # Projet dbt (dbt_project.yml + profiles.yml) ; /app/dbt dans l'image.
    dbt_dir: Path = Path(__file__).resolve().parents[2] / "dbt"


def get_settings() -> Settings:
    return Settings()
