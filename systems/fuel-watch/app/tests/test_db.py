from datetime import datetime
from pathlib import Path

import psycopg
import pytest

from fuelwatch.cli import load_file
from fuelwatch.db import LOAD_LOCK, connect, init_schema
from fuelwatch.parse import FormatError
from tests.conftest import DATABASE_URL, FIXTURES, zipped


def _count(conn: psycopg.Connection, table: str) -> int:
    with conn.cursor() as cur:
        cur.execute(f"SELECT count(*) FROM {table}")
        row = cur.fetchone()
    assert row is not None
    return int(row[0])


def test_chargement_idempotent(conn: psycopg.Connection, tmp_path: Path) -> None:
    path = zipped(tmp_path, "instantane.xml")
    vu_le = datetime(2026, 10, 25, 9, 0)
    first = load_file(conn, path, source="instantane", fichier="instantane", vu_le=vu_le)
    assert first is not None
    assert (first.stations, first.prix_lus, first.prix_nouveaux) == (3, 5, 5)
    assert _count(conn, "raw_fuel.prix") == 5
    assert _count(conn, "raw_fuel.rupture") == 1
    assert _count(conn, "raw_fuel.fermeture") == 1

    # même fichier, même contenu : rien n'est relu
    assert load_file(conn, path, source="instantane", fichier="instantane", vu_le=vu_le) is None
    # rechargé de force : aucun doublon
    again = load_file(
        conn, path, source="instantane", fichier="instantane", vu_le=vu_le, force=True
    )
    assert again is not None and again.prix_nouveaux == 0
    assert _count(conn, "raw_fuel.prix") == 5

    with conn.cursor() as cur:
        cur.execute(
            "SELECT services, horaires->0->>'nom' FROM raw_fuel.station WHERE pdv_id = 1000001"
        )
        assert cur.fetchone() == (["Lavage automatique", "Boutique alimentaire"], "Lundi")
        cur.execute("SELECT status, count(*) FROM meta.import_run GROUP BY 1")
        assert cur.fetchall() == [("succeeded", 2)]


def test_un_fichier_ancien_n_ecrase_pas_la_station(conn: psycopg.Connection) -> None:
    recent = FIXTURES / "instantane.xml"
    ancien = FIXTURES / "annee-2007.xml"
    load_file(conn, recent, source="fichier", fichier="a", vu_le=datetime(2026, 10, 25))
    load_file(conn, ancien, source="annee", fichier="b", vu_le=datetime(2007, 12, 31))
    with conn.cursor() as cur:
        cur.execute("SELECT adresse FROM raw_fuel.station WHERE pdv_id = 1000001")
        assert cur.fetchone() == ("596 AVENUE DE TREVOUX",)
    # les prix des deux fichiers s'ajoutent
    assert _count(conn, "raw_fuel.prix") == 5 + 4


def test_fin_de_rupture_mise_a_jour(conn: psycopg.Connection, tmp_path: Path) -> None:
    src = (FIXTURES / "instantane.xml").read_bytes()
    load_file(
        conn,
        FIXTURES / "instantane.xml",
        source="fichier",
        fichier="a",
        vu_le=datetime(2026, 10, 25),
    )
    fini = tmp_path / "fini.xml"
    fini.write_bytes(
        src.replace(b'fin="" type="temporaire"', b'fin="2026-10-21 08:00:00" type="temporaire"')
    )
    load_file(conn, fini, source="fichier", fichier="b", vu_le=datetime(2026, 10, 26))
    with conn.cursor() as cur:
        cur.execute("SELECT fin FROM raw_fuel.rupture")
        assert cur.fetchall() == [(datetime(2026, 10, 21, 8),)]


def test_echec_journalise(conn: psycopg.Connection, tmp_path: Path) -> None:
    bad = tmp_path / "bad.xml"
    bad.write_bytes(
        b'<pdv_liste><pdv id="1"><prix nom="Gazole" id="1" maj="hier" valeur="1"/></pdv>'
        b"</pdv_liste>"
    )
    with pytest.raises(FormatError):
        load_file(conn, bad, source="fichier", fichier="bad", vu_le=datetime(2026, 10, 25))
    with conn.cursor() as cur:
        cur.execute("SELECT status, error LIKE 'FormatError%%' FROM meta.import_run")
        assert cur.fetchall() == [("failed", True)]
    assert _count(conn, "raw_fuel.station") == 0


def test_init_schema_attend_un_chargement_en_cours(conn: psycopg.Connection) -> None:
    # Un chargement tient le verrou des écritures : init_schema attend au lieu de croiser ses
    # verrous de DDL avec les siens (deadlock vu en reprise, instantané en parallèle).
    with conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(%s)", (LOAD_LOCK,))
    other = connect(DATABASE_URL)
    try:
        with other.cursor() as cur:
            cur.execute("SET lock_timeout = '200ms'")
        other.commit()
        with pytest.raises(psycopg.errors.LockNotAvailable):
            init_schema(other)
        other.rollback()
        conn.commit()
        init_schema(other)
    finally:
        other.close()
