import io
import zipfile
from pathlib import Path

import httpx
import pytest
import yaml

from fuelwatch import archive, exogenes

APP = Path(__file__).resolve().parents[1]


def _zip_bytes() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("PrixCarburants_jour.xml", "<pdv_liste/>")
    return buf.getvalue()


def _client(handler: httpx.MockTransport) -> httpx.Client:
    return httpx.Client(transport=handler, follow_redirects=True)


def test_jour_archive_une_fois(tmp_path: Path) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, content=_zip_bytes())

    with _client(httpx.MockTransport(handler)) as client:
        path = archive.archive_day(client, tmp_path, "20261025")
        assert path == tmp_path / "jour" / "20261025.zip"
        assert zipfile.is_zipfile(path)
        archive.archive_day(client, tmp_path, "20261025")
    assert calls == ["https://donnees.roulez-eco.fr/opendata/jour/20261025"]
    assert not list(tmp_path.rglob("*.part"))


@pytest.mark.parametrize("response", [httpx.Response(404), httpx.Response(200, content=b"")])
def test_jour_absent(tmp_path: Path, response: httpx.Response) -> None:
    with (
        _client(httpx.MockTransport(lambda _req: response)) as client,
        pytest.raises(archive.NotPublished),
    ):
        archive.archive_day(client, tmp_path, "20261025")
    assert not (tmp_path / "jour" / "20261025.zip").exists()


def test_redirection_hors_source_refusee(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "donnees.roulez-eco.fr":
            return httpx.Response(302, headers={"Location": "https://ailleurs.example/x.zip"})
        return httpx.Response(200, content=_zip_bytes())

    with (
        _client(httpx.MockTransport(handler)) as client,
        pytest.raises(archive.ArchiveError, match="non officiel"),
    ):
        archive.archive_year(client, tmp_path, 2007)


def test_annee_en_cours_prise_une_fois(tmp_path: Path) -> None:
    with _client(httpx.MockTransport(lambda _r: httpx.Response(200, content=_zip_bytes()))) as c:
        first = archive.archive_current_year(c, tmp_path, 2026, "20261025")
        second = archive.archive_current_year(c, tmp_path, 2026, "20261026")
    assert first == second == tmp_path / "annee" / "2026-au-20261025.zip"


def test_cnp_autorise_les_seuls_hotes_officiels() -> None:
    """La CNP des jobs et les listes du code (open data + exogènes) donnent les mêmes hôtes."""
    docs = list(yaml.safe_load_all((APP.parent / "networkpolicy.yaml").read_text()))
    fqdns = {
        f["matchName"]
        for doc in docs
        if doc["metadata"]["name"] == "fuel-watch-jobs"
        for rule in doc["spec"]["egress"]
        for f in rule.get("toFQDNs", [])
    }
    assert fqdns == archive.OFFICIAL_HOSTS | exogenes.HOSTS
