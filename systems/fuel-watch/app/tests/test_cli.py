import io
import zipfile
from datetime import date
from pathlib import Path

import httpx
import psycopg
import pytest

from fuelwatch import archive, cli
from fuelwatch.config import Settings
from tests.conftest import DATABASE_URL, FIXTURES


def _zip_fixture() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.write(FIXTURES / "instantane.xml", arcname="PrixCarburants.xml")
    return buf.getvalue()


def test_historique_reprend_ce_qui_manque(
    conn: psycopg.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[str] = []
    body = _zip_fixture()

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path.removeprefix("/opendata/"))
        if request.url.path.endswith("/jour/20261024"):
            return httpx.Response(404)  # jour pas (encore) publié : sauté sans échec
        return httpx.Response(200, content=body)

    monkeypatch.setattr(
        archive, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )
    monkeypatch.setattr(cli, "today_paris", lambda: date(2026, 10, 26))
    settings = Settings(database_url=DATABASE_URL, archive_dir=tmp_path)

    # Premier jour couvert par ce passage : le recalcul des marts incrémentaux en repart.
    assert cli._historique(settings, depuis=2025, jours=3) == (True, date(2025, 1, 1))
    assert calls == ["annee/2025", "annee", "jour/20261023", "jour/20261024", "jour/20261025"]
    assert sorted(p.relative_to(tmp_path).as_posix() for p in tmp_path.rglob("*.zip")) == [
        "annee/2025.zip",
        "annee/2026-au-20261025.zip",
        "jour/20261023.zip",
        "jour/20261025.zip",
    ]
    with conn.cursor() as cur:
        cur.execute("SELECT fichier FROM meta.import_run WHERE status = 'succeeded' ORDER BY id")
        loaded = [r[0] for r in cur.fetchall()]
    assert loaded == [
        "annee/2025.zip",
        "annee/2026-au-20261025.zip",
        "jour/20261023.zip",
        "jour/20261025.zip",
    ]

    # Deuxième passage : seul le jour manquant est redemandé, rien n'est rechargé.
    calls.clear()
    assert cli._historique(settings, depuis=2025, jours=3) == (True, None)
    assert calls == ["jour/20261024"]
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM meta.import_run")
        assert cur.fetchone() == (4,)
