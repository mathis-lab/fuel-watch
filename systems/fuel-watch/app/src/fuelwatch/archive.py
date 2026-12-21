"""Téléchargement des fichiers de l'open data prix-carburants et archive brute.

Source officielle unique : https://www.prix-carburants.gouv.fr/rubrique/opendata/ (licence
ouverte Etalab 2.0), fichiers servis par donnees.roulez-eco.fr :

- `instantane_ruptures` : état des prix et ruptures toutes les ~10 min. **Pas archivé** : ses prix
  se retrouvent dans le fichier du jour, publié le lendemain.
- `jour/AAAAMMJJ` : tous les changements de prix d'un jour, disponible le lendemain à partir
  de 5 h, gardé 30 jours par le serveur → archivé sous `jour/AAAAMMJJ.zip`, pour toujours.
- `annee/AAAA` : tous les changements d'une année passée (depuis 2007) → `annee/AAAA.zip`.
- `annee` : l'année en cours jusqu'à la veille ; pris une fois, à la première reprise, pour
  couvrir les jours de l'année que le serveur ne sert plus en `jour/` →
  `annee/AAAA-au-AAAAMMJJ.zip`.

Écriture atomique (`.part` puis renommage) : un fichier présent est complet et lisible.
"""

import logging
import time
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

import httpx

log = logging.getLogger(__name__)

BASE_URL = "https://donnees.roulez-eco.fr/opendata"
# Seul hôte joignable : la CNP des jobs (systems/fuel-watch/networkpolicy.yaml) applique la
# même liste. Une redirection ailleurs est refusée.
OFFICIAL_HOSTS = frozenset({"donnees.roulez-eco.fr"})
USER_AGENT = "fuel-watch/0.1 (+https://github.com/mathis-lab/fuel-watch)"
ATTEMPTS = 4
RETRY_DELAY = 10.0
# Premier fichier annuel publié.
FIRST_YEAR = 2007


class ArchiveError(RuntimeError):
    pass


class NotPublished(ArchiveError):
    """Le serveur n'a pas (ou plus) ce fichier."""


def make_client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT},
        timeout=httpx.Timeout(30.0, read=300.0),
        follow_redirects=True,
    )


def _check_host(url: httpx.URL | str) -> None:
    host = urlsplit(str(url)).hostname
    if host not in OFFICIAL_HOSTS:
        raise ArchiveError(f"hôte non officiel : {host} ({url})")


def download(client: httpx.Client, url: str, dest: Path) -> Path:
    """Télécharge `url` vers `dest` (zip vérifié), avec quelques reprises espacées."""
    _check_host(url)
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    for attempt in range(1, ATTEMPTS + 1):
        try:
            with client.stream("GET", url) as resp:
                _check_host(resp.url)
                if resp.status_code == 404:
                    raise NotPublished(f"{url} : 404")
                resp.raise_for_status()
                with part.open("wb") as f:
                    for chunk in resp.iter_bytes(1 << 20):
                        f.write(chunk)
            if not zipfile.is_zipfile(part):
                # Le serveur répond 200 avec une page ou un fichier vide pour un jour absent.
                raise NotPublished(f"{url} : pas un zip ({part.stat().st_size} octets)")
            part.replace(dest)
            return dest
        except NotPublished:
            part.unlink(missing_ok=True)
            raise
        except (httpx.HTTPError, OSError) as e:
            part.unlink(missing_ok=True)
            if attempt == ATTEMPTS:
                raise ArchiveError(f"{url} : {e}") from e
            log.warning("%s : %s, nouvel essai dans %.0f s", url, e, RETRY_DELAY * attempt)
            time.sleep(RETRY_DELAY * attempt)
    raise AssertionError("inatteignable")


def archive_year(client: httpx.Client, root: Path, year: int) -> Path:
    """Année passée : immuable, téléchargée une fois."""
    dest = root / "annee" / f"{year}.zip"
    if dest.exists():
        return dest
    return download(client, f"{BASE_URL}/annee/{year}", dest)


def archive_current_year(client: httpx.Client, root: Path, year: int, until: str) -> Path:
    """Année en cours jusqu'à la veille (`until` = AAAAMMJJ) : une version, prise une fois."""
    existing = sorted((root / "annee").glob(f"{year}-au-*.zip"))
    if existing:
        return existing[-1]
    return download(client, f"{BASE_URL}/annee", root / "annee" / f"{year}-au-{until}.zip")


def archive_day(client: httpx.Client, root: Path, day: str) -> Path:
    """Fichier d'un jour (AAAAMMJJ) : immuable une fois publié, gardé pour toujours."""
    dest = root / "jour" / f"{day}.zip"
    if dest.exists():
        return dest
    return download(client, f"{BASE_URL}/jour/{day}", dest)


def fetch_instant(client: httpx.Client, dest: Path) -> Path:
    """Flux instantané, dans un fichier temporaire (pas archivé)."""
    return download(client, f"{BASE_URL}/instantane_ruptures", dest)
