from datetime import date

import httpx
import psycopg
import pytest

from fuelwatch import archive, cli, exogenes
from fuelwatch.config import Settings
from tests.conftest import DATABASE_URL, FIXTURES

BODIES = {
    exogenes.BRENT_URL: (FIXTURES / "brent.xls").read_bytes(),
    exogenes.EURUSD_URL: (FIXTURES / "eurusd.csv").read_bytes(),
    exogenes.VACANCES_URL: (FIXTURES / "vacances.json").read_bytes(),
}


def test_parse_brent() -> None:
    rows = exogenes.parse_brent(BODIES[exogenes.BRENT_URL])
    assert rows == [
        (date(1987, 5, 20), "18.63"),
        (date(2026, 10, 19), "64.12"),
        (date(2026, 10, 20), "63.5"),
    ]


def test_parse_eurusd_saute_les_jours_sans_valeur() -> None:
    rows = exogenes.parse_eurusd(BODIES[exogenes.EURUSD_URL])
    assert rows[-1] == (date(2026, 10, 20), "1.0851")
    assert len(rows) == 3


@pytest.mark.parametrize(
    ("parse", "content"),
    [
        (exogenes.parse_brent, b"<html>maintenance</html>"),
        (exogenes.parse_eurusd, b"<html>maintenance</html>"),
        (exogenes.parse_vacances, b"[]"),
        (exogenes.parse_vacances, b'[{"description": "x"}]'),
    ],
)
def test_format_inattendu(parse: object, content: bytes) -> None:
    with pytest.raises(exogenes.FormatError):
        parse(content)  # type: ignore[operator]


def test_redirection_hors_liste_refusee() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "www.eia.gov":
            return httpx.Response(302, headers={"Location": "https://ailleurs.example/b.xls"})
        return httpx.Response(200, content=b"x")

    client = httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=True)
    with client, pytest.raises(archive.ArchiveError, match="non officiel"):
        exogenes.fetch(client, exogenes.BRENT_URL)


def test_chargement_idempotent_et_revisions(
    conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    bodies = dict(BODIES)
    monkeypatch.setattr(
        archive,
        "make_client",
        lambda: httpx.Client(
            transport=httpx.MockTransport(lambda r: httpx.Response(200, content=bodies[str(r.url)]))
        ),
    )
    settings = Settings(database_url=DATABASE_URL)
    assert cli._exogenes(settings) == []
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM raw_ext.brent")
        assert cur.fetchone() == (3,)
        cur.execute("SELECT count(*), count(DISTINCT zones) FROM raw_ext.vacances")
        assert cur.fetchone() == (5, 4)
    conn.commit()

    # Même contenu : rien n'est rechargé. Une révision publiée remplace la valeur du jour.
    assert cli._exogenes(settings) == []
    bodies[exogenes.EURUSD_URL] = BODIES[exogenes.EURUSD_URL].replace(b"1.0851", b"1.0855")
    assert cli._exogenes(settings) == []
    with conn.cursor() as cur:
        cur.execute("SELECT valeur FROM raw_ext.eurusd WHERE jour = '2026-10-20'")
        assert cur.fetchone() == ("1.0855",)
        cur.execute(
            "SELECT fichier, count(*) FROM meta.import_run WHERE source = 'exogene'"
            " GROUP BY fichier ORDER BY fichier"
        )
        assert cur.fetchall() == [
            ("exogene/brent", 1),
            ("exogene/eurusd", 2),
            ("exogene/vacances", 1),
        ]


def test_une_source_en_echec_n_arrete_pas_les_autres(
    conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "data-api.ecb.europa.eu":
            return httpx.Response(503)
        return httpx.Response(200, content=BODIES[str(request.url)])

    monkeypatch.setattr(
        archive, "make_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )
    monkeypatch.setattr(exogenes.time, "sleep", lambda _s: None)
    assert cli._exogenes(Settings(database_url=DATABASE_URL)) == ["exogene/eurusd"]
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM raw_ext.brent")
        assert cur.fetchone() == (3,)
