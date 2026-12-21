"""Lecture des marts de Fuel Watch, écriture du schéma forecast."""

from importlib.resources import files

import pandas as pd
import psycopg


def connect(database_url: str) -> psycopg.Connection:
    return psycopg.connect(database_url, autocommit=False)


def init_schema(conn: psycopg.Connection) -> None:
    sql = files("fuelforecast.sql").joinpath("001_forecast.sql").read_text(encoding="utf-8")
    with conn.cursor() as cur:
        cur.execute(sql.encode())
    conn.commit()


def _frame(conn: psycopg.Connection, query: str) -> pd.DataFrame:
    with conn.cursor() as cur:
        cur.execute(query.encode())
        assert cur.description is not None
        columns = [c.name for c in cur.description]
        rows = cur.fetchall()
    conn.commit()
    return pd.DataFrame(rows, columns=columns)


def load_entree(conn: psycopg.Connection) -> pd.DataFrame:
    return _frame(
        conn,
        "SELECT jour, carburant, prix_median, brent_eur_litre, eurusd"
        " FROM marts.prevision_entree ORDER BY carburant, jour",
    )


def load_calendrier(conn: psycopg.Connection) -> pd.DataFrame:
    return _frame(
        conn,
        "SELECT jour, est_ferie, zones_en_vacances, vacances_connues"
        " FROM marts.calendrier_jour ORDER BY jour",
    )


def write_predictions(conn: psycopg.Connection, preds: pd.DataFrame, version: str) -> int:
    rows = list(
        zip(
            preds["origine"].dt.date.tolist(),
            preds["carburant"].tolist(),
            preds["horizon"].astype(int).tolist(),
            preds["jour_cible"].dt.date.tolist(),
            *(preds[c].astype(float).round(3).tolist() for c in ("valeur", "p10", "p90", "naif")),
            preds["modele"].tolist(),
            [version] * len(preds),
            strict=True,
        )
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO forecast.prediction (origine, carburant, horizon, jour_cible, valeur,"
            " p10, p90, naif, modele, version) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
            " ON CONFLICT (origine, carburant, horizon) DO UPDATE SET"
            " jour_cible = excluded.jour_cible, valeur = excluded.valeur, p10 = excluded.p10,"
            " p90 = excluded.p90, naif = excluded.naif, modele = excluded.modele,"
            " version = excluded.version, calcule_le = now()",
            rows,
        )
    conn.commit()
    return len(rows)


def write_backtest(conn: psycopg.Connection, metrics: pd.DataFrame, version: str) -> None:
    m = metrics
    rows = list(
        zip(
            [version] * len(m),
            m["carburant"].tolist(),
            m["horizon"].astype(int).tolist(),
            m["n"].astype(int).tolist(),
            m["mae_modele"].astype(float).tolist(),
            m["mae_naif"].astype(float).tolist(),
            strict=True,
        )
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO forecast.backtest (version, carburant, horizon, n, mae_modele, mae_naif)"
            " VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (version, carburant, horizon)"
            " DO UPDATE SET n = excluded.n, mae_modele = excluded.mae_modele,"
            " mae_naif = excluded.mae_naif, calcule_le = now()",
            rows,
        )
    conn.commit()


def write_suivi(conn: psycopg.Connection) -> int:
    """Erreur réalisée de chaque prévision dont le jour cible est terminé (heure de Paris).
    Tout est recalculé : la médiane d'un jour passé peut être corrigée par une reprise."""
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO forecast.erreur (origine, carburant, horizon, jour_cible, modele, version,"
            " reel, err, err_naif, dans_intervalle)"
            " SELECT p.origine, p.carburant, p.horizon, p.jour_cible, p.modele, p.version,"
            " e.prix_median, abs(p.valeur - e.prix_median), abs(p.naif - e.prix_median),"
            " e.prix_median BETWEEN p.p10 AND p.p90"
            " FROM forecast.prediction AS p JOIN marts.prevision_entree AS e"
            " ON e.jour = p.jour_cible AND e.carburant = p.carburant"
            " WHERE e.prix_median IS NOT NULL"
            " AND p.jour_cible < (now() AT TIME ZONE 'Europe/Paris')::date"
            " ON CONFLICT (origine, carburant, horizon) DO UPDATE SET"
            " modele = excluded.modele, version = excluded.version, reel = excluded.reel,"
            " err = excluded.err, err_naif = excluded.err_naif,"
            " dans_intervalle = excluded.dans_intervalle, calcule_le = now()"
            " WHERE (forecast.erreur.reel, forecast.erreur.modele, forecast.erreur.version)"
            " IS DISTINCT FROM (excluded.reel, excluded.modele, excluded.version)"
        )
        cur.execute("SELECT count(*) FROM forecast.erreur")
        row = cur.fetchone()
    conn.commit()
    return int(row[0]) if row else 0
