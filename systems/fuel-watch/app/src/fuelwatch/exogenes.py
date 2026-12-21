"""Données externes de la prévision : Brent, EUR/USD, vacances scolaires.

Sources officielles, sans clé, téléchargées en entier chaque nuit (quelques centaines de Ko) :

- Brent daté (Europe Brent Spot Price FOB, dollars par baril) : U.S. Energy Information
  Administration, série RBRTE, classeur `RBRTEd.xls` (depuis 1987). EIA le met à jour chaque
  semaine : la dernière valeur a souvent plusieurs jours de retard.
- EUR/USD : taux de référence quotidien de la Banque centrale européenne (série
  EXR.D.USD.EUR.SP00.A, API SDMX, CSV), depuis 1999, publié vers 16 h les jours ouvrés.
- Vacances scolaires : calendrier scolaire du ministère de l'Éducation nationale
  (data.education.gouv.fr, jeu `fr-en-calendrier-scolaire`, export JSON).

Rien n'est archivé : chaque source republie tout son historique à chaque fois. Le contenu
téléchargé est haché ; un contenu déjà chargé tel quel est sauté.
"""

import csv
import hashlib
import io
import json
import logging
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any
from urllib.parse import urlsplit

import httpx
import psycopg
import xlrd  # type: ignore[import-untyped]

from fuelwatch import archive
from fuelwatch.db import LOAD_LOCK, _fail_run, _start_run, already_loaded

log = logging.getLogger(__name__)

BRENT_URL = "https://www.eia.gov/dnav/pet/hist_xls/RBRTEd.xls"
EURUSD_URL = (
    "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A"
    "?format=csvdata&detail=dataonly"
)
VACANCES_URL = (
    "https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/"
    "fr-en-calendrier-scolaire/exports/json"
)
# Mêmes hôtes que la CNP des jobs (systems/fuel-watch/networkpolicy.yaml, vérifié par
# tests/test_archive.py), qui refuse toute redirection ailleurs.
HOSTS = frozenset(urlsplit(u).hostname or "" for u in (BRENT_URL, EURUSD_URL, VACANCES_URL))

VACANCES_COLONNES = (
    "description",
    "population",
    "start_date",
    "end_date",
    "location",
    "zones",
    "annee_scolaire",
)


class FormatError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class Charge:
    fichier: str
    lignes: int


def fetch(client: httpx.Client, url: str) -> bytes:
    """GET d'un hôte de la liste, sans redirection ailleurs ; quelques reprises espacées."""
    host = urlsplit(url).hostname
    if host not in HOSTS:
        raise archive.ArchiveError(f"hôte non officiel : {host} ({url})")
    for attempt in range(1, archive.ATTEMPTS + 1):
        try:
            resp = client.get(url)
            if urlsplit(str(resp.url)).hostname not in HOSTS:
                raise archive.ArchiveError(f"redirection vers un hôte non officiel : {resp.url}")
            resp.raise_for_status()
            return resp.content
        except httpx.HTTPError as e:
            if attempt == archive.ATTEMPTS:
                raise archive.ArchiveError(f"{url} : {e}") from e
            log.warning("%s : %s, nouvel essai", url, e)
            time.sleep(archive.RETRY_DELAY * attempt)
    raise AssertionError("inatteignable")


def parse_brent(content: bytes) -> list[tuple[date, str]]:
    """Classeur EIA : feuille « Data 1 », une ligne par jour (date Excel, valeur)."""
    try:
        book = xlrd.open_workbook(file_contents=content)
    except xlrd.XLRDError as e:
        raise FormatError(f"Brent : classeur illisible ({e})") from e
    names = book.sheet_names()
    sheet = book.sheet_by_name("Data 1") if "Data 1" in names else book.sheet_by_index(1)
    rows: list[tuple[date, str]] = []
    for i in range(sheet.nrows):
        jour, valeur = sheet.cell(i, 0), sheet.cell(i, 1) if sheet.ncols > 1 else None
        # Les lignes d'en-tête (titre, Sourcekey, libellés) n'ont pas de date en colonne A.
        if valeur is None or jour.ctype not in (xlrd.XL_CELL_DATE, xlrd.XL_CELL_NUMBER):
            continue
        if valeur.ctype != xlrd.XL_CELL_NUMBER:
            continue
        d = xlrd.xldate_as_datetime(jour.value, book.datemode).date()
        rows.append((d, repr(float(valeur.value))))
    if not rows:
        raise FormatError("Brent : aucune ligne datée dans le classeur")
    return rows


def parse_eurusd(content: bytes) -> list[tuple[date, str]]:
    """CSV SDMX de la BCE : colonnes TIME_PERIOD (AAAA-MM-JJ) et OBS_VALUE."""
    reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
    if not reader.fieldnames or not {"TIME_PERIOD", "OBS_VALUE"} <= set(reader.fieldnames):
        raise FormatError(f"EUR/USD : colonnes inattendues {reader.fieldnames}")
    rows = [
        (date.fromisoformat(r["TIME_PERIOD"]), r["OBS_VALUE"].strip())
        for r in reader
        if r["OBS_VALUE"] and r["OBS_VALUE"].strip() not in ("", "NaN")
    ]
    if not rows:
        raise FormatError("EUR/USD : aucune observation")
    return rows


def parse_vacances(content: bytes) -> list[tuple[str | None, ...]]:
    """Export JSON (liste d'enregistrements) ; on garde les colonnes publiées, en texte."""
    try:
        records: Any = json.loads(content)
    except json.JSONDecodeError as e:
        raise FormatError(f"vacances : JSON illisible ({e})") from e
    if not isinstance(records, list) or not records:
        raise FormatError("vacances : liste d'enregistrements vide ou absente")
    manquantes = {"start_date", "end_date", "zones"} - set(records[0])
    if manquantes:
        raise FormatError(f"vacances : champs absents {sorted(manquantes)}")
    return [
        tuple(None if r.get(c) is None else str(r[c]) for c in VACANCES_COLONNES) for r in records
    ]


def _digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _load(
    conn: psycopg.Connection,
    fichier: str,
    content: bytes,
    write: Any,
) -> Charge | None:
    digest = _digest(content)
    if already_loaded(conn, fichier, digest):
        return None
    run_id = _start_run(conn, "exogene", fichier, digest)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (LOAD_LOCK,))
            lignes = int(write(cur, run_id))
            cur.execute(
                # prix_lus = lignes lues, pour une source externe
                "UPDATE meta.import_run SET status = 'succeeded', finished_at = now(),"
                " prix_lus = %s WHERE id = %s",
                (lignes, run_id),
            )
        conn.commit()
    except Exception as e:
        _fail_run(conn, run_id, f"{type(e).__name__}: {e}")
        raise
    log.info("%s : %d lignes", fichier, lignes)
    return Charge(fichier, lignes)


def load_series(
    conn: psycopg.Connection, table: str, rows: Iterable[tuple[date, str]], content: bytes
) -> Charge | None:
    """Série datée (brent, eurusd) : dernière valeur publiée par jour (révisions comprises)."""
    assert table in ("brent", "eurusd")

    def write(cur: psycopg.Cursor[Any], run_id: int) -> int:
        data = [(d, v, run_id) for d, v in rows]
        cur.executemany(
            f"INSERT INTO raw_ext.{table} (jour, valeur, import_run_id) VALUES (%s, %s, %s)"
            " ON CONFLICT (jour) DO UPDATE SET valeur = excluded.valeur,"
            " import_run_id = excluded.import_run_id"
            f" WHERE raw_ext.{table}.valeur IS DISTINCT FROM excluded.valeur",
            data,
        )
        return len(data)

    return _load(conn, f"exogene/{table}", content, write)


def load_vacances(
    conn: psycopg.Connection, rows: list[tuple[str | None, ...]], content: bytes
) -> Charge | None:
    """Calendrier scolaire : remplacé en entier, dans la même transaction."""

    def write(cur: psycopg.Cursor[Any], run_id: int) -> int:
        cur.execute("DELETE FROM raw_ext.vacances")
        with cur.copy(
            f"COPY raw_ext.vacances ({', '.join(VACANCES_COLONNES)}, import_run_id) FROM STDIN"
        ) as copy:
            for row in rows:
                copy.write_row((*row, run_id))
        return len(rows)

    return _load(conn, "exogene/vacances", content, write)


def charger_tout(client: httpx.Client, conn: psycopg.Connection) -> list[str]:
    """Télécharge et charge les trois sources ; rend la liste de celles en échec."""
    failed: list[str] = []
    steps: tuple[tuple[str, str, Callable[[bytes], Charge | None]], ...] = (
        ("brent", BRENT_URL, lambda c: load_series(conn, "brent", parse_brent(c), c)),
        ("eurusd", EURUSD_URL, lambda c: load_series(conn, "eurusd", parse_eurusd(c), c)),
        ("vacances", VACANCES_URL, lambda c: load_vacances(conn, parse_vacances(c), c)),
    )
    for name, url, step in steps:
        try:
            loaded = step(fetch(client, url))
        except (archive.ArchiveError, FormatError, psycopg.Error) as e:
            log.error("exogene/%s ÉCHEC : %s", name, e)
            failed.append(f"exogene/{name}")
            continue
        log.info("exogene/%s : %s", name, "déjà chargé" if loaded is None else loaded.lignes)
    return failed
