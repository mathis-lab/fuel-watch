from datetime import date
from pathlib import Path

from fuelwatch import calendrier

SEED = Path(__file__).resolve().parents[1] / "dbt" / "seeds" / "jours_feries.csv"


def test_paques() -> None:
    assert calendrier.paques(2024) == date(2024, 3, 31)
    assert calendrier.paques(2026) == date(2026, 4, 5)
    assert calendrier.paques(2038) == date(2038, 4, 25)  # la plus tardive possible


def test_onze_jours_feries() -> None:
    jours = dict(calendrier.jours_feries(2026))
    assert len(jours) == 11
    assert jours[date(2026, 5, 14)] == "Ascension"
    assert jours[date(2026, 5, 25)] == "Lundi de Pentecôte"


def test_un_jour_ferie_par_date() -> None:
    assert dict(calendrier.jours_feries(2008))[date(2008, 5, 1)] == "Ascension / Fête du travail"
    assert len(calendrier.jours_feries(2008)) == 10


def test_seed_a_jour() -> None:
    """dbt/seeds/jours_feries.csv = `python -m fuelwatch.calendrier`."""
    assert SEED.read_text(encoding="utf-8") == calendrier.seed_csv()
