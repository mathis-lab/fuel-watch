"""Bout en bout : base de test + registre MLflow local (dossier), comme le CronJob."""

from pathlib import Path

import psycopg
import pytest
from mlflow import MlflowClient
from typer.testing import CliRunner

from fuelforecast.cli import app
from tests.conftest import DATABASE_URL, calendrier_brut, synthetique


def _remplir(conn: psycopg.Connection) -> None:
    import pandas as pd

    debut = (pd.Timestamp.now(tz="Europe/Paris").normalize() - pd.Timedelta(days=1000)).date()
    entree = synthetique(str(debut), 1001)
    cal = calendrier_brut(str(debut), 1070)
    with conn.cursor() as cur:
        with cur.copy("COPY marts.prevision_entree FROM STDIN") as copy:
            for r in entree.itertuples(index=False):
                copy.write_row(r)
        with cur.copy("COPY marts.calendrier_jour FROM STDIN") as copy:
            for r in cal.itertuples(index=False):
                copy.write_row((r.jour, bool(r.est_ferie), int(r.zones_en_vacances), True))
    conn.commit()


def test_quotidien(
    conn: psycopg.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _remplir(conn)
    uri = f"file:{tmp_path / 'mlruns'}"
    monkeypatch.setenv("FUELFORECAST_DATABASE_URL", DATABASE_URL)
    monkeypatch.setenv("FUELFORECAST_MLFLOW_TRACKING_URI", uri)
    monkeypatch.setenv("FUELFORECAST_BACKTEST_JOURS", "60")
    # En cluster, le serveur MLflow du ns ; ici un registre en dossier, à autoriser.
    monkeypatch.setenv("MLFLOW_ALLOW_FILE_STORE", "true")
    runner = CliRunner()

    r = runner.invoke(app, ["quotidien"])
    assert r.exit_code == 0, r.output
    client = MlflowClient(tracking_uri=uri)
    assert str(client.get_model_version_by_alias("fuel-watch-j7", "champion").version) == "1"
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*), count(DISTINCT origine), min(horizon), max(horizon),"
            " min(version), bool_and(p10 <= valeur AND valeur <= p90) FROM forecast.prediction"
        )
        assert cur.fetchone() == (14, 1, 1, 7, "1", True)
        # Le jour en cours n'est pas une origine : sa médiane n'est pas finie.
        # Date de Paris, comme l'app (current_date est en UTC : faux entre 0 h et 1-2 h).
        cur.execute(
            "SELECT origine = (now() AT TIME ZONE 'Europe/Paris')::date - 1"
            " FROM forecast.prediction LIMIT 1"
        )
        assert cur.fetchone() == (True,)
        cur.execute("SELECT count(*) FROM forecast.backtest WHERE carburant = 'tous'")
        assert cur.fetchone() == (7,)

    # Le lendemain (ici : tout de suite), le champion a moins de 7 jours : pas de réentraînement.
    r = runner.invoke(app, ["quotidien"])
    assert r.exit_code == 0, r.output
    assert len(client.search_model_versions("name='fuel-watch-j7'")) == 1
    r = runner.invoke(app, ["entrainer"])
    assert r.exit_code == 0, r.output
    assert str(client.get_model_version_by_alias("fuel-watch-j7", "champion").version) == "2"

    # Un champion d'un ancien format (sans tag) est réentraîné dès le passage suivant.
    client.delete_model_version_tag("fuel-watch-j7", "2", "format")
    r = runner.invoke(app, ["quotidien"])
    assert r.exit_code == 0, r.output
    mv = client.get_model_version_by_alias("fuel-watch-j7", "champion")
    assert (str(mv.version), mv.tags.get("format")) == ("3", "2")

    # Une semaine plus tard (ici : les prévisions reculées de 8 jours), chaque jour cible est
    # terminé : `suivre` les confronte à la médiane publiée.
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE forecast.prediction SET origine = origine - 8, jour_cible = jour_cible - 8"
        )
    conn.commit()
    r = runner.invoke(app, ["suivre"])
    assert r.exit_code == 0, r.output
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*), bool_and(x.err = abs(p.valeur - e.prix_median)::numeric(6, 3)),"
            " bool_and(x.err_naif = abs(p.naif - e.prix_median)::numeric(6, 3))"
            " FROM forecast.erreur AS x"
            " JOIN forecast.prediction AS p USING (origine, carburant, horizon)"
            " JOIN marts.prevision_entree AS e ON e.jour = x.jour_cible"
            " AND e.carburant = x.carburant"
        )
        assert cur.fetchone() == (14, True, True)
    # Rejouable : rien ne change au second passage.
    r = runner.invoke(app, ["suivre"])
    assert r.exit_code == 0, r.output
