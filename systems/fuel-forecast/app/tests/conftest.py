"""Série synthétique : un prix qui suit le Brent avec 10 jours de retard (signal que LightGBM doit
trouver, le naïf non), et une base Postgres de test qui imite les deux marts lus."""

import os
from collections.abc import Iterator

import numpy as np
import pandas as pd
import psycopg
import pytest

DATABASE_URL = os.environ.get(
    "FUELFORECAST_TEST_DATABASE_URL", "postgresql://fuelwatch:fuelwatch@localhost:5432/fuelwatch"
)
RETARD = 10


def synthetique(
    debut: str, jours: int, fuels: tuple[str, ...] = ("Gazole", "SP98")
) -> pd.DataFrame:
    rng = np.random.default_rng(0)
    days = pd.date_range(debut, periods=jours, freq="D")
    brent_usd = 80 + np.cumsum(rng.normal(0, 1.5, jours))
    eurusd = 1.1 + np.cumsum(rng.normal(0, 0.002, jours))
    brent = brent_usd / eurusd / 158.987
    rows = []
    for i, fuel in enumerate(fuels):
        base = 1.2 + 0.2 * i
        retard = np.concatenate([np.full(RETARD, brent[0]), brent[:-RETARD]])
        prix = base + 1.5 * retard + rng.normal(0, 0.002, jours)
        rows.append(
            pd.DataFrame(
                {
                    "jour": days.date,
                    "carburant": fuel,
                    "prix_median": prix.round(3),
                    "brent_eur_litre": brent,
                    "eurusd": eurusd,
                }
            )
        )
    return pd.concat(rows, ignore_index=True)


def calendrier_brut(debut: str, jours: int) -> pd.DataFrame:
    days = pd.date_range(debut, periods=jours, freq="D")
    return pd.DataFrame(
        {
            "jour": days.date,
            "est_ferie": (days.month == 1) & (days.day == 1),
            "zones_en_vacances": np.where(days.month == 8, 3, 0),
            "vacances_connues": True,
        }
    )


@pytest.fixture
def conn() -> Iterator[psycopg.Connection]:
    try:
        c = psycopg.connect(DATABASE_URL, connect_timeout=2)
    except psycopg.OperationalError:
        pytest.skip("pas de Postgres de test (FUELFORECAST_TEST_DATABASE_URL)")
    with c:
        c.execute("DROP SCHEMA IF EXISTS forecast CASCADE")
        c.execute("DROP SCHEMA IF EXISTS marts CASCADE")
        c.execute("CREATE SCHEMA marts")
        c.execute(
            "CREATE TABLE marts.prevision_entree (jour date, carburant text,"
            " prix_median numeric, brent_eur_litre double precision, eurusd numeric)"
        )
        c.execute(
            "CREATE TABLE marts.calendrier_jour (jour date, est_ferie boolean,"
            " zones_en_vacances integer, vacances_connues boolean)"
        )
        c.commit()
        yield c
