import json
import logging
import os
import tempfile
from collections.abc import Callable, Sequence
from datetime import date, datetime, timedelta
from functools import partial
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg
import typer
from psycopg.conninfo import conninfo_to_dict

from fuelwatch import archive, exogenes
from fuelwatch.config import Settings, get_settings
from fuelwatch.db import (
    Loaded,
    Source,
    already_loaded,
    connect,
    dbt_lock,
    init_schema,
    load,
    sha256,
)
from fuelwatch.parse import FormatError, iter_file

log = logging.getLogger(__name__)
PARIS = ZoneInfo("Europe/Paris")
# Modèles rafraîchis après chaque instantané (et leurs parents, légers) ; le reste
# (historiques incrémentaux) tourne une fois par jour avec `quotidien`.
LIVE_SELECTOR = "+tag:live"

app = typer.Typer(help="Fuel Watch : open data prix-carburants → PostgreSQL → dbt.")


@app.callback()
def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)


def today_paris() -> date:
    return datetime.now(PARIS).date()


def load_file(
    conn: psycopg.Connection,
    path: Path,
    *,
    source: Source,
    fichier: str,
    vu_le: datetime,
    force: bool = False,
) -> Loaded | None:
    """Charge un fichier publié ; None s'il a déjà été chargé tel quel."""
    digest = sha256(path)
    if not force and already_loaded(conn, fichier, digest):
        return None
    return load(conn, iter_file(path), source=source, fichier=fichier, digest=digest, vu_le=vu_le)


def run_dbt(settings: Settings, args: Sequence[str]) -> bool:
    """`dbt <args>` sur le projet de l'image, avec la base de FUELWATCH_DATABASE_URL."""
    # Import tardif : dbt est long à charger et inutile aux autres commandes.
    from dbt.cli.main import dbtRunner

    info = conninfo_to_dict(settings.database_url)
    for key, env in (
        ("host", "PGHOST"),
        ("port", "PGPORT"),
        ("user", "PGUSER"),
        ("password", "PGPASSWORD"),
        ("dbname", "PGDATABASE"),
    ):
        if info.get(key) is not None:
            os.environ[env] = str(info[key])
    project = str(settings.dbt_dir)
    result = dbtRunner().invoke([*args, "--project-dir", project, "--profiles-dir", project])
    return bool(result.success)


@app.command("db-init")
def db_init() -> None:
    """Crée raw_fuel, meta.import_run et marts (idempotent)."""
    with connect(get_settings().database_url) as conn:
        init_schema(conn)
    typer.echo("schémas prêts")


@app.command()
def instantane(
    dbt: bool = typer.Option(True, help="rafraîchir les marts `live` après le chargement"),
) -> None:
    """Charge le flux instantané (toutes les 10 min), puis rafraîchit les marts `live`."""
    settings = get_settings()
    with tempfile.TemporaryDirectory() as tmp, archive.make_client() as client:
        try:
            path = archive.fetch_instant(client, Path(tmp) / "instantane.zip")
        except archive.ArchiveError as e:
            typer.echo(f"instantané ÉCHEC : {e}", err=True)
            raise typer.Exit(code=1) from None
        with connect(settings.database_url) as conn:
            init_schema(conn)
            now = datetime.now(PARIS).replace(tzinfo=None, microsecond=0)
            loaded = load_file(conn, path, source="instantane", fichier="instantane", vu_le=now)
            typer.echo(_summary("instantane", loaded))
            if not dbt:
                return
            with dbt_lock(conn, wait=False) as got:
                if not got:
                    typer.echo("dbt : un autre run tient la base, passage sauté")
                    return
                if not run_dbt(settings, ["build", "--select", LIVE_SELECTOR]):
                    raise typer.Exit(code=1)


@app.command()
def historique(
    depuis: int = typer.Option(archive.FIRST_YEAR, help="première année à reprendre"),
    jours: int = typer.Option(30, help="fichiers du jour à reprendre (le serveur en garde 30)"),
) -> None:
    """Archive et charge ce qui manque : années passées, année en cours, fichiers du jour."""
    ok, _ = _historique(get_settings(), depuis, jours)
    if not ok:
        raise typer.Exit(code=1)


def _historique(settings: Settings, depuis: int, jours: int) -> tuple[bool, date | None]:
    """Rend (aucun échec, premier jour couvert par un fichier chargé à ce passage)."""
    root = settings.archive_dir
    today = today_paris()
    failed: list[str] = []
    earliest: date | None = None
    with archive.make_client() as client, connect(settings.database_url) as conn:
        init_schema(conn)

        def step(
            fichier: str, source: Source, vu_le: datetime, first: date, get: Callable[[], Path]
        ) -> None:
            nonlocal earliest
            try:
                path = get()
                loaded = load_file(conn, path, source=source, fichier=fichier, vu_le=vu_le)
            except archive.NotPublished as e:
                log.warning("%s : pas publié (%s)", fichier, e)
                return
            except (archive.ArchiveError, FormatError, OSError, psycopg.Error) as e:
                typer.echo(f"{fichier:28} ÉCHEC : {e}", err=True)
                failed.append(fichier)
                return
            typer.echo(_summary(fichier, loaded))
            if loaded is not None and (earliest is None or first < earliest):
                earliest = first

        # Les années les plus anciennes d'abord : la description des stations finit sur la
        # plus récente (cf. raw_fuel.station.vu_le).
        for year in range(max(depuis, archive.FIRST_YEAR), today.year):
            step(
                f"annee/{year}.zip",
                "annee",
                datetime(year, 12, 31, 23, 59, 59),
                date(year, 1, 1),
                partial(archive.archive_year, client, root, year),
            )

        # Début de l'année en cours que les fichiers du jour (30 derniers jours) ne couvrent
        # plus : le fichier « année en cours », une fois.
        if today - date(today.year, 1, 1) > timedelta(days=jours):
            existing = sorted((root / "annee").glob(f"{today.year}-au-*.zip"))
            until = (today - timedelta(days=1)).strftime("%Y%m%d")
            name = existing[-1].name if existing else f"{today.year}-au-{until}.zip"
            jusqu_au = datetime.strptime(name.split("-au-")[1][:8], "%Y%m%d")
            step(
                f"annee/{name}",
                "annee",
                jusqu_au.replace(hour=23, minute=59, second=59),
                date(today.year, 1, 1),
                lambda: archive.archive_current_year(client, root, today.year, until),
            )

        for offset in range(jours, 0, -1):
            day = today - timedelta(days=offset)
            if day.year < depuis:
                continue
            stamp = day.strftime("%Y%m%d")
            step(
                f"jour/{stamp}.zip",
                "jour",
                datetime(day.year, day.month, day.day, 23, 59, 59),
                day,
                partial(archive.archive_day, client, root, stamp),
            )
    if failed:
        typer.echo(f"en échec : {', '.join(failed)}", err=True)
    return not failed, earliest


@app.command("exogenes")
def exogenes_cmd() -> None:
    """Charge les données externes de la prévision : Brent, EUR/USD, vacances scolaires."""
    if _exogenes(get_settings()):
        raise typer.Exit(code=1)


def _exogenes(settings: Settings) -> list[str]:
    with archive.make_client() as client, connect(settings.database_url) as conn:
        init_schema(conn)
        failed = exogenes.charger_tout(client, conn)
    if failed:
        typer.echo(f"en échec : {', '.join(failed)}", err=True)
    return failed


@app.command()
def quotidien(
    depuis: int = typer.Option(archive.FIRST_YEAR, help="première année à reprendre"),
) -> None:
    """Passage de la nuit : historique, exogènes, puis `dbt build` complet (attend le verrou)."""
    settings = get_settings()
    ok, earliest = _historique(settings, depuis, 30)
    # Données externes ensuite : un échec (source injoignable) n'empêche pas le build, les
    # marts de la prévision gardent les dernières valeurs connues.
    ok = not _exogenes(settings) and ok
    args = ["build"]
    # Un fichier ancien chargé à ce passage (année reprise après un échec) : les marts
    # incrémentaux, qui ne recalculent que les 3 derniers jours, repartent de son premier jour.
    if earliest is not None and earliest < today_paris() - timedelta(days=2):
        args += ["--vars", json.dumps({"recalcul_depuis": earliest.isoformat()})]
    with connect(settings.database_url) as conn, dbt_lock(conn, wait=True):
        ok = run_dbt(settings, args) and ok
    if not ok:
        raise typer.Exit(code=1)


@app.command()
def charger(
    fichier: Path, force: bool = typer.Option(False, help="recharger même si connu")
) -> None:
    """Charge un fichier local (zip ou XML publié) : développement, CI, reprise à la main."""
    settings = get_settings()
    with connect(settings.database_url) as conn:
        init_schema(conn)
        now = datetime.now(PARIS).replace(tzinfo=None, microsecond=0)
        loaded = load_file(
            conn, fichier, source="fichier", fichier=f"local/{fichier.name}", vu_le=now, force=force
        )
    typer.echo(_summary(fichier.name, loaded))


@app.command(
    context_settings={"allow_extra_args": True, "ignore_unknown_options": True},
)
def dbt(ctx: typer.Context) -> None:
    """`dbt <args>` sur le projet de l'image, sous le verrou des runs dbt (ex. `dbt build`)."""
    settings = get_settings()
    with connect(settings.database_url) as conn, dbt_lock(conn, wait=True):
        if not run_dbt(settings, ctx.args):
            raise typer.Exit(code=1)


def _summary(name: str, loaded: Loaded | None) -> str:
    if loaded is None:
        return f"{name:28} déjà chargé"
    return (
        f"{name:28} stations={loaded.stations} prix={loaded.prix_lus}"
        f" nouveaux={loaded.prix_nouveaux}"
    )
