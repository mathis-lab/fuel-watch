"""Commandes : `entrainer` (backtest + registre MLflow), `prevoir` (prévision du jour par le
modèle champion), `suivre` (erreur réalisée des prévisions passées), `quotidien` (ce que lance le
CronJob : réentraîne une fois par semaine, prévoit et suit chaque jour)."""

import json
import logging
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import mlflow
import mlflow.pyfunc
import pandas as pd
import typer
from mlflow import MlflowClient
from mlflow.exceptions import MlflowException

from fuelforecast import db, features, train
from fuelforecast.config import Settings, get_settings
from fuelforecast.model import PARAMS, ROUNDS, J7Model, save

log = logging.getLogger(__name__)
PARIS = ZoneInfo("Europe/Paris")
ALIAS = "champion"
# Le modèle est réentraîné quand le champion a plus de 7 jours (ou n'existe pas).
REENTRAINER_APRES = timedelta(days=7)
# Format du modèle publié (tag de la version) : un champion d'un format plus ancien est
# réentraîné sans attendre 7 jours. 2 = choix naïf / LightGBM par carburant.
FORMAT = "2"
# Ce que le modèle publié importe pour servir (inférence de la PR 3c).
PIP_REQUIREMENTS = ["lightgbm==4.7.0", "numpy==2.5.4", "pandas==3.0.6"]

app = typer.Typer(help="Fuel Forecast : prévision J+1..J+7 du prix médian national.")


@app.callback()
def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


def today_paris() -> date:
    return datetime.now(PARIS).date()


def _donnees(settings: Settings) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Panel et calendrier. Le jour en cours est écarté : sa médiane n'est pas finie."""
    with db.connect(settings.database_url) as conn:
        db.init_schema(conn)
        entree = db.load_entree(conn)
        cal = db.load_calendrier(conn)
    entree = entree[pd.to_datetime(entree["jour"]).dt.date < today_paris()]
    return features.panel(entree), features.calendrier(cal)


def _setup(settings: Settings) -> MlflowClient:
    mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
    mlflow.set_experiment(settings.experiment)
    return MlflowClient()


def _entrainer(settings: Settings, p: pd.DataFrame, cal: pd.DataFrame) -> str:
    client = _setup(settings)
    res = train.backtest(p, cal, settings.backtest_jours)
    scores = train.skill(res.metriques)
    pub = train.publie(res)
    scores |= {
        f"gain_publie_h{h}": 1 - float(r["err"]) / float(r["naif"]) for h, r in pub.iterrows()
    }
    log.info(
        "backtest : choix=%s gain moyen sur le naïf=%.1f %% (modèle publié : %.1f %%)",
        res.choix,
        100 * scores["gain_moyen"],
        100 * (1 - pub["err"].mean() / pub["naif"].mean()),
    )
    fin = p.loc[p["y"].notna(), "origine"].max()
    with mlflow.start_run(run_name=f"j7-{fin:%Y-%m-%d}"):
        mlflow.log_params(
            {
                **PARAMS,
                "rounds": ROUNDS,
                "backtest_jours": settings.backtest_jours,
                "fin_donnees": f"{fin:%Y-%m-%d}",
                "choix": json.dumps(res.choix, sort_keys=True),
            }
        )
        mlflow.log_metrics(scores)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            res.metriques.to_csv(root / "backtest.csv", index=False)
            mlflow.log_artifact(str(root / "backtest.csv"))
            lgbm = "lightgbm" in res.choix.values()
            boosters = train.entrainer(p, cal) if lgbm else {}
            save(root / "modele", boosters, train.meta(res, {"fin_donnees": f"{fin:%Y-%m-%d}"}))
            info = mlflow.pyfunc.log_model(
                name="model",
                python_model=J7Model(),
                artifacts={"modele": str(root / "modele")},
                registered_model_name=settings.model_name,
                pip_requirements=PIP_REQUIREMENTS,
            )
    version = str(info.registered_model_version)
    client.set_model_version_tag(settings.model_name, version, "format", FORMAT)
    client.set_registered_model_alias(settings.model_name, ALIAS, version)
    with db.connect(settings.database_url) as conn:
        db.write_backtest(conn, res.metriques, version)
    log.info("modèle %s v%s publié (alias %s)", settings.model_name, version, ALIAS)
    return version


def _champion(settings: Settings) -> tuple[str, datetime, str | None] | None:
    client = _setup(settings)
    try:
        mv = client.get_model_version_by_alias(settings.model_name, ALIAS)
    except MlflowException:
        return None
    cree = datetime.fromtimestamp(mv.creation_timestamp / 1000, UTC)
    return str(mv.version), cree, mv.tags.get("format")


def _prevoir(settings: Settings, p: pd.DataFrame, cal: pd.DataFrame, version: str) -> int:
    _setup(settings)
    modele = mlflow.pyfunc.load_model(f"models:/{settings.model_name}/{version}")
    preds = modele.predict(train.a_prevoir(p, cal))
    with db.connect(settings.database_url) as conn:
        n = db.write_predictions(conn, preds, version)
    log.info(
        "%d prévisions écrites (v%s, origine %s)", n, version, f"{preds['origine'].max():%Y-%m-%d}"
    )
    return n


def _suivre(settings: Settings) -> None:
    with db.connect(settings.database_url) as conn:
        n = db.write_suivi(conn)
        with conn.cursor() as cur:
            cur.execute(
                "SELECT round(100 * avg(err), 2), round(100 * avg(err_naif), 2), count(*)"
                " FROM forecast.erreur"
                " WHERE jour_cible >= (now() AT TIME ZONE 'Europe/Paris')::date - 28"
            )
            mae, naif, recents = cur.fetchone() or (None, None, 0)
    log.info(
        "suivi : %d prévisions échues, sur 28 jours (%d) erreur moyenne %s c/l (naïf %s)",
        n,
        recents,
        mae,
        naif,
    )


@app.command()
def entrainer() -> None:
    """Backtest, entraînement et publication d'une nouvelle version (alias champion)."""
    settings = get_settings()
    p, cal = _donnees(settings)
    _entrainer(settings, p, cal)


@app.command()
def prevoir() -> None:
    """Prévision J+1..J+7 depuis le dernier jour complet, par le modèle champion."""
    settings = get_settings()
    champion = _champion(settings)
    if champion is None:
        raise typer.BadParameter("aucun modèle champion : lancer `fuelforecast entrainer`")
    p, cal = _donnees(settings)
    _prevoir(settings, p, cal, champion[0])


@app.command()
def suivre() -> None:
    """Erreur réalisée des prévisions dont le jour cible est terminé (table forecast.erreur)."""
    settings = get_settings()
    with db.connect(settings.database_url) as conn:
        db.init_schema(conn)
    _suivre(settings)


@app.command()
def quotidien() -> None:
    """Réentraîne si le champion a plus de 7 jours, d'un ancien format ou absent, prévoit, puis
    mesure l'erreur réalisée des prévisions échues."""
    settings = get_settings()
    p, cal = _donnees(settings)
    champion = _champion(settings)
    if (
        champion is None
        or datetime.now(UTC) - champion[1] > REENTRAINER_APRES
        or champion[2] != FORMAT
    ):
        version = _entrainer(settings, p, cal)
    else:
        version = champion[0]
    _prevoir(settings, p, cal, version)
    _suivre(settings)
