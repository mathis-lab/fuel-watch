from datetime import datetime
from pathlib import Path

import pytest

from fuelwatch.parse import FormatError, iter_file, parse_date
from tests.conftest import FIXTURES, zipped


def test_instantane_zip(tmp_path: Path) -> None:
    pdvs = list(iter_file(zipped(tmp_path, "instantane.xml")))
    assert [p.pdv_id for p in pdvs] == [1000001, 1000002, 2000003]

    first = pdvs[0]
    published = (first.latitude, first.longitude, first.cp, first.pop)
    assert published == ("4620114", "519791", "01000", "R")
    assert first.ville == "SAINT-DENIS-LèS-BOURG"  # ISO-8859-1 décodé
    assert first.services == ["Lavage automatique", "Boutique alimentaire"]
    assert first.automate_24_24 is True
    assert first.horaires is not None
    assert first.horaires[0]["plages"] == [{"ouverture": "06.00", "fermeture": "22.00"}]
    assert first.horaires[1]["ferme"] is True
    assert [(p.carburant, p.valeur) for p in first.prix] == [("Gazole", "1.689"), ("E10", "1.759")]
    assert first.prix[0].maj == datetime(2026, 10, 25, 8, 12, 31)
    assert len(first.ruptures) == 1
    assert first.ruptures[0].carburant == "SP95" and first.ruptures[0].fin is None

    assert pdvs[1].fermetures[0].fin == datetime(2026, 10, 2)
    # coordonnées vides, carburant listé sans prix
    assert pdvs[2].latitude is None
    assert [p.carburant for p in pdvs[2].prix] == ["Gazole"]


def test_annee_ancienne_xml_nu() -> None:
    pdvs = list(iter_file(FIXTURES / "annee-2007.xml"))
    gazole = [p for p in pdvs[0].prix if p.carburant == "Gazole"]
    assert [(p.maj, p.valeur) for p in gazole] == [
        (datetime(2007, 1, 2, 9, 1, 58), "1047"),
        (datetime(2007, 1, 9, 8, 30), "1039"),
    ]
    assert pdvs[1].latitude == "46.21"  # déjà en degrés : normalisé par dbt


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("2026-10-25 08:12:31", datetime(2026, 10, 25, 8, 12, 31)),
        ("2007-01-02T09:01:58", datetime(2007, 1, 2, 9, 1, 58)),
        ("2007-01-02T09:01:58+01:00", datetime(2007, 1, 2, 9, 1, 58)),
        ("2026-10-25", datetime(2026, 10, 25)),
        ("", None),
        (None, None),
    ],
)
def test_parse_date(value: str | None, expected: datetime | None) -> None:
    assert parse_date(value) == expected


def test_parse_date_illisible() -> None:
    with pytest.raises(FormatError):
        parse_date("25/10/2026")
