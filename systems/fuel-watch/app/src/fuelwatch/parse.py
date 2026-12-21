"""Lecture des fichiers XML de l'open data prix-carburants, en flux.

Un fichier (instantané, jour ou année, zippé) est une liste de points de vente :

    <pdv_liste>
      <pdv id="1000001" latitude="4620114" longitude="519791" cp="01000" pop="R">
        <adresse>…</adresse><ville>…</ville>
        <horaires automate-24-24="1"><jour id="1" nom="Lundi" ferme="">
          <horaire ouverture="06.00" fermeture="22.00"/></jour>…</horaires>
        <services><service>Lavage automatique</service>…</services>
        <prix nom="Gazole" id="1" maj="2026-10-25 08:12:31" valeur="1.689"/>
        <rupture id="2" nom="SP95" debut="…" fin="" type="temporaire"/>
        <fermeture type="T" debut="…" fin=""/>
      </pdv>
    </pdv_liste>

Un fichier « année » répète `<prix>` à chaque changement ; l'instantané n'a que le dernier.
On garde les valeurs telles que publiées (coordonnées en PTV_GEODECIMAL, prix en euros ou en
millièmes selon les années) : leur normalisation se fait dans dbt (staging), testée. Seule
la date `maj`, clé de dédoublonnage, est lue ici (heure de Paris, sans fuseau).
"""

import zipfile
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import IO, Any

from lxml import etree


class FormatError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class Prix:
    carburant_id: int
    carburant: str
    maj: datetime
    valeur: str


@dataclass(frozen=True, slots=True)
class Rupture:
    carburant_id: int
    carburant: str
    debut: datetime
    fin: datetime | None
    type: str | None


@dataclass(frozen=True, slots=True)
class Fermeture:
    type: str | None
    debut: datetime
    fin: datetime | None


@dataclass(slots=True)
class PointDeVente:
    pdv_id: int
    latitude: str | None
    longitude: str | None
    cp: str | None
    pop: str | None
    adresse: str | None = None
    ville: str | None = None
    automate_24_24: bool | None = None
    horaires: list[dict[str, Any]] | None = None
    services: list[str] = field(default_factory=list)
    prix: list[Prix] = field(default_factory=list)
    ruptures: list[Rupture] = field(default_factory=list)
    fermetures: list[Fermeture] = field(default_factory=list)


def parse_date(value: str | None) -> datetime | None:
    """`2026-10-25 08:12:31`, `2007-01-02T09:01:58` (anciens fichiers) ou vide."""
    if not value or not value.strip():
        return None
    text = value.strip().replace("T", " ")[:19]
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    raise FormatError(f"date illisible : {value!r}")


def _text(el: Any) -> str | None:
    if el is None or el.text is None:
        return None
    return " ".join(el.text.split()) or None


def _attr(el: Any, name: str) -> str | None:
    value = el.get(name)
    if value is None:
        return None
    return value.strip() or None


def _carburant(el: Any) -> tuple[int, str]:
    raw_id = _attr(el, "id")
    nom = _attr(el, "nom") or _attr(el, "fuel")
    if raw_id is None or nom is None:
        raise FormatError(f"carburant sans id ou nom : {dict(el.attrib)}")
    return int(raw_id), nom


def _horaires(el: Any) -> tuple[bool | None, list[dict[str, Any]] | None]:
    if el is None:
        return None, None
    automate = _attr(el, "automate-24-24")
    jours = [
        {
            "id": int(jour.get("id")),
            "nom": _attr(jour, "nom"),
            "ferme": _attr(jour, "ferme") == "1",
            "plages": [
                {"ouverture": _attr(h, "ouverture"), "fermeture": _attr(h, "fermeture")}
                for h in jour.iter("horaire")
            ],
        }
        for jour in el.iter("jour")
        if jour.get("id")
    ]
    return (automate == "1") if automate is not None else None, jours or None


def _point_de_vente(el: Any) -> PointDeVente:
    raw_id = el.get("id")
    if not raw_id:
        raise FormatError("pdv sans id")
    automate, horaires = _horaires(el.find("horaires"))
    pdv = PointDeVente(
        pdv_id=int(raw_id),
        latitude=_attr(el, "latitude"),
        longitude=_attr(el, "longitude"),
        cp=_attr(el, "cp"),
        pop=_attr(el, "pop"),
        adresse=_text(el.find("adresse")),
        ville=_text(el.find("ville")),
        automate_24_24=automate,
        horaires=horaires,
        services=[s for s in (_text(s) for s in el.iter("service")) if s],
    )
    for p in el.iter("prix"):
        valeur = _attr(p, "valeur")
        maj = parse_date(p.get("maj"))
        if valeur is None or maj is None:
            continue  # balise vide : carburant listé sans prix publié
        carburant_id, nom = _carburant(p)
        pdv.prix.append(Prix(carburant_id, nom, maj, valeur))
    for r in el.iter("rupture"):
        debut = parse_date(r.get("debut"))
        if debut is None:
            continue
        carburant_id, nom = _carburant(r)
        pdv.ruptures.append(
            Rupture(carburant_id, nom, debut, parse_date(r.get("fin")), _attr(r, "type"))
        )
    for f in el.iter("fermeture"):
        debut = parse_date(f.get("debut"))
        if debut is None:
            continue
        pdv.fermetures.append(Fermeture(_attr(f, "type"), debut, parse_date(f.get("fin"))))
    return pdv


def iter_xml(stream: IO[bytes]) -> Iterator[PointDeVente]:
    """Points de vente d'un flux XML, un par un (mémoire bornée sur un fichier annuel)."""
    # recover : les fichiers anciens ont quelques caractères invalides dans les adresses.
    for _event, el in etree.iterparse(stream, events=("end",), tag="pdv", recover=True):
        yield _point_de_vente(el)
        # Libère le pdv lu et ses frères déjà traités.
        el.clear()
        while el.getprevious() is not None:
            del el.getparent()[0]


def iter_file(path: Path) -> Iterator[PointDeVente]:
    """Points de vente d'un fichier publié : zip contenant un XML, ou XML nu."""
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith(".xml")]
            if len(names) != 1:
                raise FormatError(f"{path.name} : un XML attendu, trouvé {names}")
            with zf.open(names[0]) as stream:
                yield from iter_xml(stream)
    else:
        with path.open("rb") as stream:
            yield from iter_xml(stream)
