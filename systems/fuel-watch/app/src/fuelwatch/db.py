"""Chargement brut dans raw_fuel, journalisé dans meta.import_run.

Un fichier est chargé dans une seule transaction : COPY vers des tables temporaires, puis
INSERT … ON CONFLICT vers raw_fuel. Recharger un fichier (ou deux instantanés qui se
recouvrent) n'ajoute rien : un prix est identifié par (station, carburant, maj).
"""

import hashlib
import json
import logging
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from importlib.resources import files
from pathlib import Path
from typing import Literal

import psycopg

from fuelwatch.parse import PointDeVente

log = logging.getLogger(__name__)

Source = Literal["instantane", "jour", "annee", "fichier", "exogene"]

# Verrou consultatif des runs dbt : le run de 10 min saute son passage si le quotidien tient
# la base, le quotidien attend la fin du run en cours.
DBT_LOCK = 0x4655454C  # "FUEL"
# Verrou de transaction des écritures dans raw_fuel (chargement d'un fichier, init_schema) :
# un instantané et la reprise d'une année tournent en même temps, et le DDL idempotent
# d'init_schema (CREATE INDEX IF NOT EXISTS prend un ShareLock) croisé avec les INSERT d'un
# chargement donnait un deadlock. Pris en premier, il sérialise les deux.
LOAD_LOCK = 0x4655454D


@dataclass(frozen=True, slots=True)
class Loaded:
    run_id: int
    stations: int
    prix_lus: int
    prix_nouveaux: int


def connect(database_url: str) -> psycopg.Connection:
    return psycopg.connect(database_url, autocommit=False)


def init_schema(conn: psycopg.Connection) -> None:
    """Crée raw_fuel, raw_ext, meta.import_run et marts (sql/*.sql dans l'ordre). Idempotent."""
    scripts = sorted(
        (f for f in files("fuelwatch.sql").iterdir() if f.name.endswith(".sql")),
        key=lambda f: f.name,
    )
    with conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(%s)", (LOAD_LOCK,))
        for script in scripts:
            cur.execute(script.read_text(encoding="utf-8").encode())
    conn.commit()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def already_loaded(conn: psycopg.Connection, fichier: str, digest: str) -> bool:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT 1 FROM meta.import_run"
            " WHERE fichier = %s AND sha256 = %s AND status = 'succeeded' LIMIT 1",
            (fichier, digest),
        )
        return cur.fetchone() is not None


def _start_run(conn: psycopg.Connection, source: Source, fichier: str, digest: str) -> int:
    # Hors de la transaction de chargement : un échec laisse une ligne `failed` lisible.
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO meta.import_run (source, fichier, sha256) VALUES (%s, %s, %s)"
            " RETURNING id",
            (source, fichier, digest),
        )
        row = cur.fetchone()
    conn.commit()
    assert row is not None
    return int(row[0])


def _fail_run(conn: psycopg.Connection, run_id: int, error: str) -> None:
    conn.rollback()
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE meta.import_run SET status = 'failed', finished_at = now(), error = %s"
            " WHERE id = %s",
            (error[:2000], run_id),
        )
    conn.commit()


_TEMP_TABLES = """
CREATE TEMP TABLE _station (LIKE raw_fuel.station INCLUDING DEFAULTS) ON COMMIT DROP;
CREATE TEMP TABLE _prix (LIKE raw_fuel.prix) ON COMMIT DROP;
CREATE TEMP TABLE _rupture (LIKE raw_fuel.rupture) ON COMMIT DROP;
CREATE TEMP TABLE _fermeture (LIKE raw_fuel.fermeture) ON COMMIT DROP;
"""

_MERGE = {
    # Une station peut apparaître plusieurs fois dans un même fichier ancien : DISTINCT ON
    # garde une ligne, sinon ON CONFLICT refuserait de toucher deux fois la même clé.
    "station": """
        INSERT INTO raw_fuel.station AS s
        SELECT DISTINCT ON (pdv_id) * FROM _station ORDER BY pdv_id
        ON CONFLICT (pdv_id) DO UPDATE SET
            latitude = excluded.latitude, longitude = excluded.longitude, cp = excluded.cp,
            pop = excluded.pop, adresse = excluded.adresse, ville = excluded.ville,
            automate_24_24 = excluded.automate_24_24, horaires = excluded.horaires,
            services = excluded.services, vu_le = excluded.vu_le,
            import_run_id = excluded.import_run_id
        WHERE excluded.vu_le >= s.vu_le
    """,
    "prix": """
        INSERT INTO raw_fuel.prix
        SELECT DISTINCT ON (pdv_id, carburant_id, maj) * FROM _prix
        ORDER BY pdv_id, carburant_id, maj
        ON CONFLICT DO NOTHING
    """,
    # La fin d'une rupture est publiée après coup : on la met à jour.
    "rupture": """
        INSERT INTO raw_fuel.rupture AS r
        SELECT DISTINCT ON (pdv_id, carburant_id, debut) * FROM _rupture
        ORDER BY pdv_id, carburant_id, debut, fin DESC NULLS LAST
        ON CONFLICT (pdv_id, carburant_id, debut) DO UPDATE SET
            fin = coalesce(excluded.fin, r.fin), type = excluded.type
    """,
    "fermeture": """
        INSERT INTO raw_fuel.fermeture AS f
        SELECT DISTINCT ON (pdv_id, debut) * FROM _fermeture
        ORDER BY pdv_id, debut, fin DESC NULLS LAST
        ON CONFLICT (pdv_id, debut) DO UPDATE SET
            fin = coalesce(excluded.fin, f.fin), type = excluded.type
    """,
}


def load(
    conn: psycopg.Connection,
    pdvs: Iterable[PointDeVente],
    *,
    source: Source,
    fichier: str,
    digest: str,
    vu_le: datetime,
) -> Loaded:
    """Charge des points de vente dans raw_fuel, en une transaction journalisée."""
    run_id = _start_run(conn, source, fichier, digest)
    stations = prix_lus = 0
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (LOAD_LOCK,))
            cur.execute(_TEMP_TABLES)
            # Un seul COPY ouvert à la fois par connexion : les prix (l'essentiel du volume,
            # des millions de lignes dans un fichier annuel) partent en flux, le reste
            # (quelques milliers de lignes) attend la fin du fichier en mémoire.
            station_rows: list[tuple[object, ...]] = []
            rupture_rows: list[tuple[object, ...]] = []
            fermeture_rows: list[tuple[object, ...]] = []
            with cur.copy("COPY _prix FROM STDIN") as copy:
                for pdv in pdvs:
                    stations += 1
                    station_rows.append(_station_row(pdv, vu_le, run_id))
                    for p in pdv.prix:
                        prix_lus += 1
                        copy.write_row(
                            (pdv.pdv_id, p.carburant_id, p.carburant, p.maj, p.valeur, run_id)
                        )
                    rupture_rows.extend(
                        (pdv.pdv_id, r.carburant_id, r.carburant, r.debut, r.fin, r.type, run_id)
                        for r in pdv.ruptures
                    )
                    fermeture_rows.extend(
                        (pdv.pdv_id, f.debut, f.fin, f.type, run_id) for f in pdv.fermetures
                    )
            for table, rows in (
                ("_station", station_rows),
                ("_rupture", rupture_rows),
                ("_fermeture", fermeture_rows),
            ):
                with cur.copy(f"COPY {table} FROM STDIN") as copy:
                    for row in rows:
                        copy.write_row(row)
            counts: dict[str, int] = {}
            for table, sql in _MERGE.items():
                cur.execute(sql)
                counts[table] = cur.rowcount
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE meta.import_run SET status = 'succeeded', finished_at = now(),"
                " stations = %s, prix_lus = %s, prix_nouveaux = %s WHERE id = %s",
                (stations, prix_lus, counts["prix"], run_id),
            )
        conn.commit()
    except Exception as e:
        _fail_run(conn, run_id, f"{type(e).__name__}: {e}")
        raise
    log.info(
        "%s : %d stations, %d prix lus, %d nouveaux", fichier, stations, prix_lus, counts["prix"]
    )
    return Loaded(run_id, stations, prix_lus, counts["prix"])


def _station_row(pdv: PointDeVente, vu_le: datetime, run_id: int) -> tuple[object, ...]:
    horaires = json.dumps(pdv.horaires, ensure_ascii=False) if pdv.horaires else None
    return (
        pdv.pdv_id,
        pdv.latitude,
        pdv.longitude,
        pdv.cp,
        pdv.pop,
        pdv.adresse,
        pdv.ville,
        pdv.automate_24_24,
        horaires,
        pdv.services or None,
        vu_le,
        run_id,
    )


@contextmanager
def dbt_lock(conn: psycopg.Connection, *, wait: bool) -> Iterator[bool]:
    """Verrou consultatif de session autour d'un run dbt ; rend False s'il est pris."""
    conn.commit()
    with conn.cursor() as cur:
        if wait:
            cur.execute("SELECT pg_advisory_lock(%s)", (DBT_LOCK,))
            got = True
        else:
            cur.execute("SELECT pg_try_advisory_lock(%s)", (DBT_LOCK,))
            row = cur.fetchone()
            got = bool(row and row[0])
    conn.commit()
    try:
        yield got
    finally:
        if got:
            with conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_unlock(%s)", (DBT_LOCK,))
            conn.commit()


def table_exists(conn: psycopg.Connection, name: str) -> bool:
    with conn.cursor() as cur:
        cur.execute("SELECT to_regclass(%s) IS NOT NULL", (name,))
        row = cur.fetchone()
    conn.commit()
    return bool(row and row[0])
